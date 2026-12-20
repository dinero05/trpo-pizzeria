-- 02_create_tables.sql — создание 7 таблиц, ограничений и индексов (MySQL 8.0+, InnoDB)
USE pizzeria;

CREATE TABLE IF NOT EXISTS pizza_statuses (
  code        VARCHAR(32)  NOT NULL PRIMARY KEY,
  title       VARCHAR(100) NOT NULL UNIQUE,
  sort_order  TINYINT      NOT NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS order_statuses (
  code        VARCHAR(32)  NOT NULL PRIMARY KEY,
  title       VARCHAR(100) NOT NULL UNIQUE,
  sort_order  TINYINT      NOT NULL UNIQUE,
  is_final    BOOLEAN      NOT NULL DEFAULT FALSE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pizza_sizes (
  diameter_cm   TINYINT       NOT NULL PRIMARY KEY,
  price_factor  DECIMAL(3,2)  NOT NULL,
  extra_minutes TINYINT       NOT NULL DEFAULT 0,
  CONSTRAINT chk_size_diameter CHECK (diameter_cm IN (25, 30, 35)),
  CONSTRAINT chk_size_factor   CHECK (price_factor > 0),
  CONSTRAINT chk_size_minutes  CHECK (extra_minutes >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS accounts (
  id               CHAR(36)     NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  email            VARCHAR(320) NOT NULL UNIQUE,
  password_hash    VARCHAR(255) NOT NULL,
  full_name        VARCHAR(200) NOT NULL,
  role             ENUM('USER','OPERATOR','ADMIN') NOT NULL,
  phone            VARCHAR(20)  NULL,
  delivery_address VARCHAR(300) NULL,
  email_confirmed  BOOLEAN      NOT NULL DEFAULT TRUE,
  is_logged_in     BOOLEAN      NOT NULL DEFAULT FALSE,
  is_blocked       BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT chk_acc_email_lower CHECK (email = LOWER(email)),
  CONSTRAINT chk_acc_name        CHECK (CHAR_LENGTH(TRIM(full_name)) > 0),
  CONSTRAINT chk_acc_phone       CHECK (phone IS NULL OR phone REGEXP '^\\+375[0-9]{9}$')
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pizzas (
  id                CHAR(36)      NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  name              VARCHAR(100)  NOT NULL UNIQUE,
  description       VARCHAR(500)  NOT NULL,
  base_price        DECIMAL(8,2)  NOT NULL,
  base_cook_minutes SMALLINT      NOT NULL,
  status_code       VARCHAR(32)   NOT NULL DEFAULT 'ON_SALE',
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_pizza_status  FOREIGN KEY (status_code) REFERENCES pizza_statuses (code),
  CONSTRAINT chk_pizza_name   CHECK (CHAR_LENGTH(TRIM(name)) > 0),
  CONSTRAINT chk_pizza_price  CHECK (base_price > 0),
  CONSTRAINT chk_pizza_mins   CHECK (base_cook_minutes BETWEEN 1 AND 120)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orders (
  id               CHAR(36)      NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  account_id       CHAR(36)      NOT NULL,
  status_code      VARCHAR(32)   NOT NULL DEFAULT 'ACCEPTED',
  phone            VARCHAR(20)   NOT NULL,
  delivery_address VARCHAR(300)  NOT NULL,
  comment          VARCHAR(500)  NULL,
  total_price      DECIMAL(10,2) NOT NULL DEFAULT 0,
  cook_minutes     SMALLINT      NULL,
  created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_order_account FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_status  FOREIGN KEY (status_code) REFERENCES order_statuses (code),
  CONSTRAINT chk_order_total  CHECK (total_price >= 0),
  CONSTRAINT chk_order_time   CHECK (cook_minutes IS NULL OR cook_minutes > 0),
  INDEX idx_orders_account (account_id),
  INDEX idx_orders_status (status_code)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS order_items (
  id          CHAR(36)      NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  order_id    CHAR(36)      NOT NULL,
  pizza_id    CHAR(36)      NOT NULL,
  size_cm     TINYINT       NOT NULL,
  quantity    TINYINT       NOT NULL,
  item_price  DECIMAL(10,2) NOT NULL,
  created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_item_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_item_pizza FOREIGN KEY (pizza_id) REFERENCES pizzas (id) ON DELETE RESTRICT,
  CONSTRAINT fk_item_size  FOREIGN KEY (size_cm) REFERENCES pizza_sizes (diameter_cm),
  CONSTRAINT chk_item_qty   CHECK (quantity BETWEEN 1 AND 20),
  CONSTRAINT chk_item_price CHECK (item_price > 0),
  INDEX idx_items_order (order_id)
) ENGINE=InnoDB;
