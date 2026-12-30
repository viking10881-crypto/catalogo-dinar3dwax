CREATE TABLE IF NOT EXISTS pedidos (
  id TEXT PRIMARY KEY,
  cliente_nombre TEXT NOT NULL,
  cliente_whatsapp TEXT NOT NULL,
  cliente_ciudad TEXT NOT NULL,
  cliente_direccion TEXT NOT NULL,
  cliente_correo TEXT NOT NULL,
  items JSONB NOT NULL,
  total NUMERIC(12, 2) NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente',
  mp_preference_id TEXT,
  mp_payment_id TEXT,
  comprobante_url TEXT NOT NULL DEFAULT '',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS comprobante_url TEXT NOT NULL DEFAULT '';
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS produccion_estado TEXT NOT NULL DEFAULT 'sin_enviar';
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS produccion_info JSONB NOT NULL DEFAULT '{}';
ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS cliente_cedula TEXT NOT NULL DEFAULT '';

CREATE SEQUENCE IF NOT EXISTS pedidos_numero_seq START WITH 100001;

CREATE TABLE IF NOT EXISTS productos (
  referencia TEXT PRIMARY KEY,
  tipo TEXT NOT NULL,
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL DEFAULT '',
  peso NUMERIC(10, 2) NOT NULL DEFAULT 0,
  peso_cera NUMERIC(10, 2) NOT NULL DEFAULT 0,
  material_tipo TEXT NOT NULL DEFAULT 'Oro 18k',
  precio_base NUMERIC(12, 2) NOT NULL,
  material TEXT NOT NULL DEFAULT '',
  medidas JSONB NOT NULL DEFAULT '{}',
  tallas JSONB NOT NULL DEFAULT '[]',
  imagenes JSONB NOT NULL DEFAULT '[]',
  modelo_stl TEXT NOT NULL DEFAULT '',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE productos ADD COLUMN IF NOT EXISTS modelo_stl TEXT NOT NULL DEFAULT '';
ALTER TABLE productos ADD COLUMN IF NOT EXISTS imagenes JSONB NOT NULL DEFAULT '[]';
ALTER TABLE productos DROP COLUMN IF EXISTS imagen;
ALTER TABLE productos ADD COLUMN IF NOT EXISTS peso_cera NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE productos ADD COLUMN IF NOT EXISTS material_tipo TEXT NOT NULL DEFAULT 'Oro 18k';
ALTER TABLE productos DROP COLUMN IF EXISTS volumen;
ALTER TABLE productos ADD COLUMN IF NOT EXISTS subcategoria TEXT NOT NULL DEFAULT '';

-- Fila única (id siempre 1) con la configuración editable del sitio.
CREATE TABLE IF NOT EXISTS configuracion (
  id INTEGER PRIMARY KEY DEFAULT 1,
  whatsapp_numero TEXT NOT NULL DEFAULT '573028432867',
  divisor_peso_oro18k NUMERIC(10, 4) NOT NULL DEFAULT 16.5,
  precio_por_gramo_cera NUMERIC(12, 2) NOT NULL DEFAULT 50000,
  banco_nombre TEXT NOT NULL DEFAULT 'Bancolombia',
  banco_tipo_cuenta TEXT NOT NULL DEFAULT 'Ahorros',
  banco_numero_cuenta TEXT NOT NULL DEFAULT '',
  banco_titular TEXT NOT NULL DEFAULT '',
  banco_documento TEXT NOT NULL DEFAULT '',
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT configuracion_fila_unica CHECK (id = 1)
);
INSERT INTO configuracion (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE configuracion ADD COLUMN IF NOT EXISTS banco_nombre TEXT NOT NULL DEFAULT 'Bancolombia';
ALTER TABLE configuracion ADD COLUMN IF NOT EXISTS banco_tipo_cuenta TEXT NOT NULL DEFAULT 'Ahorros';
ALTER TABLE configuracion ADD COLUMN IF NOT EXISTS banco_numero_cuenta TEXT NOT NULL DEFAULT '';
ALTER TABLE configuracion ADD COLUMN IF NOT EXISTS banco_titular TEXT NOT NULL DEFAULT '';
ALTER TABLE configuracion ADD COLUMN IF NOT EXISTS banco_documento TEXT NOT NULL DEFAULT '';
ALTER TABLE configuracion ADD COLUMN IF NOT EXISTS banner_imagenes JSONB NOT NULL DEFAULT '[]';

-- Personas que trabajan para el taller (diseñadores u otro rol), para poder
-- registrarles pagos por sus servicios. Se muestran como "Colaborador" en
-- el admin (pedido del cliente) pero la tabla/columnas se quedan con el
-- nombre original: renombrarlas es una migración de datos aparte que no
-- aporta nada visible, solo riesgo.
CREATE TABLE IF NOT EXISTS trabajadores (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  rol TEXT NOT NULL DEFAULT 'Diseñador',
  telefono TEXT NOT NULL DEFAULT '',
  documento TEXT NOT NULL DEFAULT '',
  notas TEXT NOT NULL DEFAULT '',
  activo BOOLEAN NOT NULL DEFAULT true,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE trabajadores ADD COLUMN IF NOT EXISTS tipo_documento TEXT NOT NULL DEFAULT 'CC';
ALTER TABLE trabajadores ADD COLUMN IF NOT EXISTS correo TEXT NOT NULL DEFAULT '';
ALTER TABLE trabajadores ADD COLUMN IF NOT EXISTS direccion TEXT NOT NULL DEFAULT '';
ALTER TABLE trabajadores ADD COLUMN IF NOT EXISTS foto_url TEXT NOT NULL DEFAULT '';
ALTER TABLE trabajadores ADD COLUMN IF NOT EXISTS banco_nombre TEXT NOT NULL DEFAULT '';
ALTER TABLE trabajadores ADD COLUMN IF NOT EXISTS banco_numero_cuenta TEXT NOT NULL DEFAULT '';
ALTER TABLE trabajadores ADD COLUMN IF NOT EXISTS banco_tipo_cuenta TEXT NOT NULL DEFAULT 'Ahorros';

-- Registro de compras/consumo de materiales (cera, oro, etc.).
CREATE TABLE IF NOT EXISTS materiales (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  cantidad NUMERIC(12, 2) NOT NULL DEFAULT 0,
  unidad TEXT NOT NULL DEFAULT 'g',
  costo_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  proveedor TEXT NOT NULL DEFAULT '',
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  notas TEXT NOT NULL DEFAULT '',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Pagos hechos a un trabajador por sus servicios (p. ej. diseños entregados).
CREATE TABLE IF NOT EXISTS pagos_trabajadores (
  id SERIAL PRIMARY KEY,
  trabajador_id INTEGER NOT NULL REFERENCES trabajadores(id) ON DELETE CASCADE,
  concepto TEXT NOT NULL DEFAULT '',
  monto NUMERIC(12, 2) NOT NULL DEFAULT 0,
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  metodo_pago TEXT NOT NULL DEFAULT 'Transferencia',
  notas TEXT NOT NULL DEFAULT '',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Un pago puede quedar sin fecha (p. ej. importado de un Excel que no la
-- anota) hasta que el admin se la ponga. Mientras tanto no cuenta en
-- Finanzas (que filtra por fecha), pero sí en el total pagado al colaborador.
ALTER TABLE pagos_trabajadores ALTER COLUMN fecha DROP NOT NULL;

-- Registros diseñadores (/admin/registros-disenos.html): cada diseño a la
-- medida que se le encarga a un diseñador para un cliente. valor_diseno es
-- lo que se le paga al diseñador (sus pagos son filas de pagos_trabajadores
-- con registro_diseno_id, así cuentan en Finanzas y en Colaboradores).
-- precio_cliente es lo que se le cobra al cliente por el diseño: se suma al
-- OT cuando se envía al taller (pestaña "Ventas diseños") y se cobra en su
-- Cuenta de cobro. estado: en_diseno -> entregado (el diseñador lo entregó)
-- -> en_taller (ya tiene OT, ot_id).
CREATE TABLE IF NOT EXISTS registros_diseno (
  id SERIAL PRIMARY KEY,
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  cliente TEXT NOT NULL,
  cliente_telefono TEXT NOT NULL DEFAULT '',
  trabajador_id INTEGER REFERENCES trabajadores(id) ON DELETE RESTRICT,
  diseno TEXT NOT NULL,
  descripcion TEXT NOT NULL DEFAULT '',
  valor_diseno NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (valor_diseno >= 0),
  precio_cliente NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (precio_cliente >= 0),
  estado TEXT NOT NULL DEFAULT 'en_diseno' CHECK (estado IN ('en_diseno', 'entregado', 'en_taller')),
  archivo_stl_url TEXT NOT NULL DEFAULT '',
  archivo_stl_nombre TEXT NOT NULL DEFAULT '',
  imagen_url TEXT NOT NULL DEFAULT '',
  ot_id INTEGER,
  enviado_taller_en TIMESTAMPTZ,
  notas TEXT NOT NULL DEFAULT '',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Pago a un diseñador hecho desde un registro de diseño (null = pago suelto
-- de /admin/pagos). tipo_pago: 'abono' | 'pago_total' (solo en esos).
ALTER TABLE pagos_trabajadores ADD COLUMN IF NOT EXISTS registro_diseno_id INTEGER REFERENCES registros_diseno(id) ON DELETE RESTRICT;
ALTER TABLE pagos_trabajadores ADD COLUMN IF NOT EXISTS tipo_pago TEXT;
CREATE INDEX IF NOT EXISTS pagos_trabajadores_registro_diseno_idx ON pagos_trabajadores (registro_diseno_id);

-- Pagos del CLIENTE por un diseño (adelanto / abono / pago completo) hechos
-- antes de enviarlo al taller. Mientras taller_pago_id es null cuentan como
-- entrada en Finanzas desde aquí. Al enviar el diseño al taller se vuelven
-- pagos del OT (taller_pago_id = id del pago allá) y desde entonces los
-- cuenta el taller, no esta tabla. Los pagos de un diseño que ya está en el
-- taller se registran directo allá (no pasan por esta tabla).
CREATE TABLE IF NOT EXISTS pagos_cliente_diseno (
  id SERIAL PRIMARY KEY,
  registro_diseno_id INTEGER NOT NULL REFERENCES registros_diseno(id) ON DELETE RESTRICT,
  fecha DATE NOT NULL,
  monto NUMERIC(12, 2) NOT NULL CHECK (monto > 0),
  tipo TEXT NOT NULL CHECK (tipo IN ('adelanto', 'abono', 'pago_completo')),
  medio_pago TEXT NOT NULL CHECK (medio_pago IN ('efectivo', 'transferencia', 'consignacion', 'tarjeta')),
  taller_pago_id INTEGER,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pagos_cliente_diseno_registro_idx ON pagos_cliente_diseno (registro_diseno_id);

-- Fecha en que se le promete entregar la prenda al cliente (opcional, editable).
ALTER TABLE registros_diseno ADD COLUMN IF NOT EXISTS fecha_entrega DATE;

-- Solicitudes de diseño personalizado (página pública personalizados.html):
-- el cliente describe la joya que quiere y opcionalmente adjunta una
-- referencia (imagen/boceto/PDF, subida directo a Blob). Se gestionan desde
-- /admin/solicitudes.html, y cada solicitud nueva también avisa por correo.
CREATE TABLE IF NOT EXISTS solicitudes_diseno (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  tipo_joya TEXT NOT NULL DEFAULT '',
  presupuesto TEXT NOT NULL DEFAULT '',
  descripcion TEXT NOT NULL DEFAULT '',
  archivo_url TEXT NOT NULL DEFAULT '',
  archivo_nombre TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT 'nueva',
  notas TEXT NOT NULL DEFAULT '',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Cotización y entrega de la solicitud (página de detalle del admin):
-- precio y tiempo que se le cotizan al cliente, y los archivos terminados
-- (STL, 3DM, renders, video) como lista JSON de { url, nombre }.
ALTER TABLE solicitudes_diseno ADD COLUMN IF NOT EXISTS precio_cotizado NUMERIC(12, 2);
ALTER TABLE solicitudes_diseno ADD COLUMN IF NOT EXISTS tiempo_entrega TEXT NOT NULL DEFAULT '';
ALTER TABLE solicitudes_diseno ADD COLUMN IF NOT EXISTS entregables JSONB NOT NULL DEFAULT '[]';
ALTER TABLE solicitudes_diseno ADD COLUMN IF NOT EXISTS actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now();

-- La misma tabla recibe también las solicitudes de impresión de un STL
-- que ya trae el cliente (sección "Impresión STL" de index.html): se
-- distinguen por tipo_solicitud ('diseno' | 'impresion'), y "cantidad" es
-- cuántas piezas en cera pide de ese archivo.
ALTER TABLE solicitudes_diseno ADD COLUMN IF NOT EXISTS tipo_solicitud TEXT NOT NULL DEFAULT 'diseno';
ALTER TABLE solicitudes_diseno ADD COLUMN IF NOT EXISTS cantidad INTEGER NOT NULL DEFAULT 1;

-- Gastos operativos (arriendo, servicios, caja menor...), sección Gastos del
-- admin. Tres estados: 'pagado' (salió el dinero: cuenta en flujo de caja
-- por fecha_pago y en rentabilidad por fecha), 'por_pagar' (solo
-- rentabilidad) y 'pendiente' (falta un dato o confirmar: no cuenta en
-- ninguno). origen_ref marca lo importado del Excel para no duplicarlo.
CREATE TABLE IF NOT EXISTS gastos (
  id SERIAL PRIMARY KEY,
  fecha DATE,
  descripcion TEXT NOT NULL,
  monto NUMERIC(12, 2) NOT NULL CHECK (monto > 0),
  tipo TEXT NOT NULL CHECK (tipo IN ('fijo', 'caja_menor', 'otro', 'retiro_dueno')),
  categoria TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pagado' CHECK (estado IN ('pagado', 'por_pagar', 'pendiente')),
  fecha_pago DATE,
  medio_pago TEXT NOT NULL DEFAULT 'sin_dato'
    CHECK (medio_pago IN ('efectivo', 'transferencia', 'consignacion', 'tarjeta', 'sin_dato')),
  establecimiento TEXT NOT NULL DEFAULT '',
  notas TEXT NOT NULL DEFAULT '',
  origen_ref TEXT UNIQUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (estado = 'pendiente' OR fecha IS NOT NULL),
  CHECK (estado <> 'pagado' OR fecha_pago IS NOT NULL)
);

-- Tipo 'retiro_dueno': plata del negocio que el dueño se lleva para uso
-- personal. Sale de caja (cuenta en el flujo) pero no es un gasto del
-- negocio (no cuenta en la rentabilidad). Se reemplaza la restricción para
-- que las bases creadas antes de este tipo también lo acepten.
ALTER TABLE gastos DROP CONSTRAINT IF EXISTS gastos_tipo_check;
ALTER TABLE gastos ADD CONSTRAINT gastos_tipo_check CHECK (tipo IN ('fijo', 'caja_menor', 'otro', 'retiro_dueno'));

-- Materiales: es_cera separa la compra de cera (sale de caja pero no es
-- costo hasta que se imprime, ver lib/finanzas.js) del resto de insumos.
-- medio_pago, para el flujo de caja y la futura Caja.
ALTER TABLE materiales ADD COLUMN IF NOT EXISTS es_cera BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE materiales ADD COLUMN IF NOT EXISTS medio_pago TEXT NOT NULL DEFAULT 'sin_dato'
  CHECK (medio_pago IN ('efectivo', 'transferencia', 'consignacion', 'tarjeta', 'sin_dato'));

-- Ventas de vitrina: ventas de mostrario (en persona, no del catálogo ni del
-- taller). Siempre se pagan de una vez (no hay estado pendiente): fecha es
-- a la vez la fecha de la venta y la del cobro.
-- categoria es libre (hay demasiados tipos de pieza/servicio para una lista
-- fija): anillos/dijes/aretes/cadenas/pulseras siguen apareciendo como
-- sugerencia en el formulario, pero no son obligatorios.
CREATE TABLE IF NOT EXISTS ventas_vitrina (
  id SERIAL PRIMARY KEY,
  fecha DATE NOT NULL,
  cliente TEXT NOT NULL DEFAULT '',
  descripcion TEXT NOT NULL,
  categoria TEXT NOT NULL,
  servicios TEXT NOT NULL DEFAULT '',
  medio_pago TEXT NOT NULL DEFAULT 'sin_dato'
    CHECK (medio_pago IN ('efectivo', 'transferencia', 'consignacion', 'tarjeta', 'sin_dato')),
  monto NUMERIC(12, 2) NOT NULL CHECK (monto > 0),
  notas TEXT NOT NULL DEFAULT '',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- La base ya creada con la versión anterior tenía la categoría limitada a
-- tipo de pieza: se libera y se agrega la columna servicios.
ALTER TABLE ventas_vitrina DROP CONSTRAINT IF EXISTS ventas_vitrina_categoria_check;
ALTER TABLE ventas_vitrina ADD COLUMN IF NOT EXISTS servicios TEXT NOT NULL DEFAULT '';
