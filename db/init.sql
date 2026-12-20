-- init.sql — единый скрипт быстрого развёртывания БД «Пиццерия» (MySQL 8.0+)
-- Запуск из корня проекта: mysql -u root -p < db/init.sql
SOURCE db/01_create_database.sql;
SOURCE db/02_create_tables.sql;
SOURCE db/03_seed.sql;
