-- Esquema inicial de Tienda Perritos (se ejecuta solo al crear una base de datos vacía)
SET NAMES utf8mb4;
CREATE DATABASE IF NOT EXISTS tienda_perritos CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE tienda_perritos;

CREATE TABLE IF NOT EXISTS productos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    descripcion VARCHAR(255),
    precio DECIMAL(10,2) NOT NULL,
    stock INT NOT NULL,
    CONSTRAINT chk_stock_no_negativo CHECK (stock >= 0)
);

CREATE TABLE IF NOT EXISTS pedidos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    producto_id INT NOT NULL,
    producto_nombre VARCHAR(100) NOT NULL,
    cantidad INT NOT NULL,
    cliente VARCHAR(100) NOT NULL,
    total DECIMAL(12,2) NOT NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'CONFIRMADO',
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_pedidos_producto (producto_id)
);

INSERT INTO productos (nombre, descripcion, precio, stock) VALUES
('Alimento Cachorro Premium', 'Sabor a pollo, razas pequeñas', 19990, 15),
('Alimento Adulto Light', 'Control de peso, razas medianas', 17990, 8),
('Snacks Dentales', 'Ayuda a la limpieza dental', 5990, 30),
('Alimento Adulto Carne', 'Sabor carne, todas las razas', 15990, 40),
('Collar Reflectante', 'Ajustable, talla M', 7990, 25),
('Cama Ortopédica', 'Espuma viscoelástica, talla L', 39990, 6);
