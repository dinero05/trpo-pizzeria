-- 03_seed.sql — начальное заполнение справочников, учётных записей (bcrypt), меню и заказов
USE pizzeria;

INSERT IGNORE INTO pizza_statuses (code, title, sort_order) VALUES
  ('ON_SALE', 'в продаже', 1),
  ('PAUSED', 'временно недоступна', 2),
  ('ARCHIVED', 'снята с продажи', 3);

INSERT IGNORE INTO order_statuses (code, title, sort_order, is_final) VALUES
  ('ACCEPTED', 'принят', 1, FALSE),
  ('COOKING', 'готовится', 2, FALSE),
  ('ASSEMBLED', 'собран', 3, FALSE),
  ('DELIVERING', 'в доставке', 4, FALSE),
  ('COMPLETED', 'доставлен', 5, TRUE),
  ('CANCELLED', 'отменён', 6, TRUE);

INSERT IGNORE INTO pizza_sizes (diameter_cm, price_factor, extra_minutes) VALUES
  (25, 1.00, 0),
  (30, 1.30, 4),
  (35, 1.60, 8);

-- Пароли: Admin12345!, Oper12345!, User12345!
INSERT IGNORE INTO accounts (id, email, password_hash, full_name, role, phone, delivery_address, email_confirmed, is_logged_in, is_blocked) VALUES
  ('00000000-0000-4000-8000-000000000001', 'admin@pizzeria.by', '$2b$08$uzxygtIojHmtmfmsYbF2qebduwdCC61YbUrFViw90uURC.TCFVVWi', 'Мороз Дмитрий Александрович', 'ADMIN', '+375291111111', 'г. Минск, ул. Казинца, д. 21/3', TRUE, FALSE, FALSE),
  ('00000000-0000-4000-8000-000000000002', 'operator@pizzeria.by', '$2b$08$MOAEhdRlieNj8Jr6nLg0Ye3ZlkQxit1w0ex8od5yWGj4vpko6guVe', 'Петрова Анна Сергеевна', 'OPERATOR', '+375292222222', NULL, TRUE, FALSE, FALSE),
  ('00000000-0000-4000-8000-000000000003', 'user@pizzeria.by', '$2b$08$E7HrllhXyaMSL28wfYONWONTzEYCOP0y1cj.1BnBWB3GE0pQtjYQy', 'Иванов Иван Иванович', 'USER', '+375293333333', 'г. Минск, пр. Независимости, д. 58, кв. 12', TRUE, FALSE, FALSE);

INSERT IGNORE INTO pizzas (id, name, description, base_price, base_cook_minutes, status_code) VALUES
  ('10000000-0000-4000-8000-000000000001', 'Маргарита', 'Томатный соус, сыр моцарелла, свежий базилик', 20.00, 8, 'ON_SALE'),
  ('10000000-0000-4000-8000-000000000002', 'Пепперони', 'Томатный соус, моцарелла, острая колбаса пепперони', 24.00, 10, 'ON_SALE'),
  ('10000000-0000-4000-8000-000000000003', 'Четыре сыра', 'Сливочный соус, моцарелла, чеддер, пармезан, дорблю', 27.00, 11, 'ON_SALE'),
  ('10000000-0000-4000-8000-000000000004', 'Гавайская', 'Томатный соус, моцарелла, куриное филе, ананасы', 23.00, 10, 'PAUSED');

INSERT IGNORE INTO orders (id, account_id, status_code, phone, delivery_address, comment, total_price, cook_minutes) VALUES
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'COOKING', '+375293333333', 'г. Минск, пр. Независимости, д. 58, кв. 12', 'Без лука, пожалуйста', 76.00, 34),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', 'ACCEPTED', '+375293333333', 'г. Минск, ул. Притыцкого, д. 29', 'Позвонить за 5 минут', 27.00, 11);

INSERT IGNORE INTO order_items (id, order_id, pizza_id, size_cm, quantity, item_price) VALUES
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 30, 2, 52.00),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 25, 1, 24.00),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', 25, 1, 27.00);
