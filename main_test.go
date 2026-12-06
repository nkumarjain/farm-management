package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDecodeTransaction(t *testing.T) {
	valid := `{"date":"2026-10-12","type":"income","amount":1200.5,"category":" फसल बिक्री ","crop":" टमाटर ","paid_by_or_received_by":" ग्राहक ","notes":" बिक्री "}`
	r := httptest.NewRequest("POST", "/api/transactions", strings.NewReader(valid))
	w := httptest.NewRecorder()
	transaction, ok := decode(w, r)
	if !ok {
		t.Fatalf("valid transaction rejected: %s", w.Body.String())
	}
	if transaction.Category != "फसल बिक्री" || transaction.Crop != "टमाटर" || transaction.Notes != "बिक्री" {
		t.Fatalf("text fields were not trimmed: %#v", transaction)
	}
}

func TestDecodeRejectsInvalidTransaction(t *testing.T) {
	cases := []string{
		`{"date":"2026-02-30","type":"income","amount":1,"category":"sale","crop":"wheat","notes":"sale"}`,
		`{"date":"2026-10-12","type":"gift","amount":1,"category":"sale","crop":"wheat","notes":"sale"}`,
		`{"date":"2026-10-12","type":"expense","amount":0,"category":"seed","crop":"wheat","notes":"purchase"}`,
		`{"date":"2026-10-12","type":"expense","amount":1,"category":"","crop":"wheat","notes":"purchase"}`,
	}
	for _, body := range cases {
		r := httptest.NewRequest("POST", "/api/transactions", strings.NewReader(body))
		w := httptest.NewRecorder()
		if _, ok := decode(w, r); ok {
			t.Errorf("invalid transaction accepted: %s", body)
		}
		if w.Code != 400 {
			t.Errorf("expected HTTP 400, got %d", w.Code)
		}
	}
}
