package main

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-sql-driver/mysql"
)

type Transaction struct {
	ID        int64     `json:"id"`
	Date      string    `json:"date"`
	Type      string    `json:"type"`
	Amount    float64   `json:"amount"`
	Category  string    `json:"category"`
	Crop      string    `json:"crop"`
	Party     string    `json:"paid_by_or_received_by"`
	Notes     string    `json:"notes"`
	CreatedAt time.Time `json:"created_at,omitempty"`
	UpdatedAt time.Time `json:"updated_at,omitempty"`
}

type API struct{ db *sql.DB }

var datePattern = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

func main() {
	if err := loadEnvFile(".env"); err != nil {
		log.Fatalf("Could not load .env: %v", err)
	}
	addr := env("SERVER_ADDR", ":8080")
	connectionString, err := dsn()
	if err != nil {
		log.Fatal(err)
	}
	db, err := sql.Open("mysql", connectionString)
	if err != nil {
		log.Fatal(err)
	}
	db.SetConnMaxLifetime(3 * time.Minute)
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(5)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		log.Fatalf("MySQL connection failed: %v", err)
	}
	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.RealIP, middleware.Recoverer, middleware.Logger)
	r.Use(cors)
	r.Get("/api/health", func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, 200, map[string]string{"status": "ok"}) })
	api := API{db: db}
	r.Route("/api/transactions", func(r chi.Router) {
		r.Get("/", api.list)
		r.Post("/", api.create)
		r.Route("/{id}", func(r chi.Router) { r.Put("/", api.update); r.Delete("/", api.delete) })
	})
	log.Printf("Farm Management API listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, r))
}
func env(k, fallback string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return fallback
}

// loadEnvFile loads simple KEY=VALUE entries from .env. Values already
// provided by the process environment take precedence.
func loadEnvFile(path string) error {
	f, err := os.Open(path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	lineNumber := 0
	for scanner.Scan() {
		lineNumber++
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		key = strings.TrimSpace(key)
		if !ok || key == "" {
			return fmt.Errorf("invalid entry on line %d", lineNumber)
		}
		value = strings.TrimSpace(value)
		if len(value) >= 2 && ((value[0] == '"' && value[len(value)-1] == '"') || (value[0] == '\'' && value[len(value)-1] == '\'')) {
			value = value[1 : len(value)-1]
		}
		if _, exists := os.LookupEnv(key); !exists {
			if err := os.Setenv(key, value); err != nil {
				return fmt.Errorf("set %s from .env: %w", key, err)
			}
		}
	}
	return scanner.Err()
}

func dsn() (string, error) {
	// Do not fall back to local credentials: a missing remote configuration
	// should fail clearly instead of accidentally targeting another database.
	values := map[string]string{
		"DB_HOST":     os.Getenv("DB_HOST"),
		"DB_USER":     os.Getenv("DB_USER"),
		"DB_PASSWORD": os.Getenv("DB_PASSWORD"),
		"DB_NAME":     os.Getenv("DB_NAME"),
	}
	for key, value := range values {
		if strings.TrimSpace(value) == "" {
			return "", fmt.Errorf("%s must be set", key)
		}
	}
	port := env("DB_PORT", "4000")
	cfg := mysql.Config{
		User: values["DB_USER"], Passwd: values["DB_PASSWORD"],
		Net: "tcp", Addr: net.JoinHostPort(values["DB_HOST"], port),
		DBName: values["DB_NAME"], ParseTime: true,
		Collation: "utf8mb4_unicode_ci", TLSConfig: env("DB_TLS", "true"),
		AllowNativePasswords: true,
	}
	return cfg.FormatDSN(), nil
}
func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(204)
			return
		}
		next.ServeHTTP(w, r)
	})
}
func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
func fail(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}
func decode(w http.ResponseWriter, r *http.Request) (Transaction, bool) {
	var t Transaction
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	d.DisallowUnknownFields()
	if err := d.Decode(&t); err != nil {
		fail(w, 400, "Invalid JSON request")
		return t, false
	}
	if !datePattern.MatchString(t.Date) {
		fail(w, 400, "date must use YYYY-MM-DD")
		return t, false
	}
	if _, err := time.Parse("2006-01-02", t.Date); err != nil {
		fail(w, 400, "Invalid date")
		return t, false
	}
	if t.Type != "income" && t.Type != "expense" {
		fail(w, 400, "type must be income or expense")
		return t, false
	}
	if t.Amount <= 0 || t.Amount > 99999999999.99 {
		fail(w, 400, "amount must be greater than zero and within range")
		return t, false
	}
	t.Category = strings.TrimSpace(t.Category)
	t.Crop = strings.TrimSpace(t.Crop)
	t.Party = strings.TrimSpace(t.Party)
	t.Notes = strings.TrimSpace(t.Notes)
	if len(t.Category) == 0 || len(t.Category) > 100 || len(t.Crop) == 0 || len(t.Crop) > 100 || len(t.Party) > 100 || len(t.Notes) == 0 || len(t.Notes) > 500 {
		fail(w, 400, "category, crop, notes and party must meet length requirements")
		return t, false
	}
	return t, true
}

const columns = `id, DATE_FORMAT(date,'%Y-%m-%d'), type, amount, category, crop, paid_by_or_received_by, notes, created_at, updated_at`

func scan(row interface{ Scan(...any) error }) (Transaction, error) {
	var t Transaction
	err := row.Scan(&t.ID, &t.Date, &t.Type, &t.Amount, &t.Category, &t.Crop, &t.Party, &t.Notes, &t.CreatedAt, &t.UpdatedAt)
	return t, err
}
func (a API) list(w http.ResponseWriter, r *http.Request) {
	q := `SELECT ` + columns + ` FROM transactions WHERE 1=1`
	args := []any{}
	from, to, category := r.URL.Query().Get("from"), r.URL.Query().Get("to"), r.URL.Query().Get("category")
	for _, d := range []string{from, to} {
		if d != "" {
			if !datePattern.MatchString(d) {
				fail(w, 400, "date filters must use YYYY-MM-DD")
				return
			}
			if _, e := time.Parse("2006-01-02", d); e != nil {
				fail(w, 400, "Invalid date filter")
				return
			}
		}
	}
	if from != "" {
		q += ` AND date >= ?`
		args = append(args, from)
	}
	if to != "" {
		q += ` AND date <= ?`
		args = append(args, to)
	}
	if category != "" {
		q += ` AND category = ?`
		args = append(args, category)
	}
	q += ` ORDER BY date DESC, id DESC`
	rows, err := a.db.QueryContext(r.Context(), q, args...)
	if err != nil {
		fail(w, 500, "Could not list transactions")
		return
	}
	defer rows.Close()
	out := []Transaction{}
	for rows.Next() {
		t, e := scan(rows)
		if e != nil {
			fail(w, 500, "Could not read transactions")
			return
		}
		out = append(out, t)
	}
	if err = rows.Err(); err != nil {
		fail(w, 500, "Could not read transactions")
		return
	}
	writeJSON(w, 200, out)
}
func (a API) create(w http.ResponseWriter, r *http.Request) {
	t, ok := decode(w, r)
	if !ok {
		return
	}
	result, err := a.db.ExecContext(r.Context(), `INSERT INTO transactions (date,type,amount,category,crop,paid_by_or_received_by,notes) VALUES (?,?,?,?,?,?,?)`, t.Date, t.Type, t.Amount, t.Category, t.Crop, t.Party, t.Notes)
	if err != nil {
		fail(w, 500, "Could not create transaction")
		return
	}
	t.ID, _ = result.LastInsertId()
	writeJSON(w, 201, t)
}
func transactionID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, e := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if e != nil || id < 1 {
		fail(w, 400, "Invalid transaction id")
		return 0, false
	}
	return id, true
}
func (a API) update(w http.ResponseWriter, r *http.Request) {
	id, ok := transactionID(w, r)
	if !ok {
		return
	}
	t, ok := decode(w, r)
	if !ok {
		return
	}
	result, err := a.db.ExecContext(r.Context(), `UPDATE transactions SET date=?,type=?,amount=?,category=?,crop=?,paid_by_or_received_by=?,notes=? WHERE id=?`, t.Date, t.Type, t.Amount, t.Category, t.Crop, t.Party, t.Notes, id)
	if err != nil {
		fail(w, 500, "Could not update transaction")
		return
	}
	n, _ := result.RowsAffected()
	if n == 0 {
		var exists int
		e := a.db.QueryRowContext(r.Context(), `SELECT 1 FROM transactions WHERE id=?`, id).Scan(&exists)
		if errors.Is(e, sql.ErrNoRows) {
			fail(w, 404, "Transaction not found")
			return
		}
		if e != nil {
			fail(w, 500, "Could not update transaction")
			return
		}
	}
	t.ID = id
	writeJSON(w, 200, t)
}
func (a API) delete(w http.ResponseWriter, r *http.Request) {
	id, ok := transactionID(w, r)
	if !ok {
		return
	}
	result, err := a.db.ExecContext(r.Context(), `DELETE FROM transactions WHERE id=?`, id)
	if err != nil {
		fail(w, 500, "Could not delete transaction")
		return
	}
	n, _ := result.RowsAffected()
	if n == 0 {
		fail(w, 404, "Transaction not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
