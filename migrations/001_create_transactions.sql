CREATE DATABASE IF NOT EXISTS farm_management CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE farm_management;

CREATE TABLE IF NOT EXISTS transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  date DATE NOT NULL,
  type ENUM('income','expense') NOT NULL,
  amount DECIMAL(13,2) NOT NULL,
  category VARCHAR(100) NOT NULL,
  crop VARCHAR(100) NOT NULL,
  paid_by_or_received_by VARCHAR(100) NOT NULL DEFAULT '',
  notes VARCHAR(500) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  farmer_id BIGINT UNSIGNED NULL,
  INDEX idx_transactions_date (date),
  INDEX idx_transactions_category (category),
  INDEX idx_transactions_farmer_date (farmer_id, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
