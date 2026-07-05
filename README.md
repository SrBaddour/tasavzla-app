# TasaVzla 💱

Aplicación para comercios en Venezuela que trabajan con doble tasa (BCV / Binance P2P):
tasas en tiempo real, promedio para nómina, calculadora y lista de precios en bolívares desde Excel.

## Cómo iniciar

1. Doble clic en **INICIAR.bat** (abre el navegador automáticamente en http://localhost:3000).
2. Deja la ventana negra abierta mientras uses la app: es el servidor.

Requisito: Node.js (ya instalado en esta PC).

## Qué hace

| Sección | Función |
|---|---|
| **Tasas y Calculadora** | Muestra BCV, Binance P2P y Promedio con el **% de diferencia** entre ellas. Convierte USD ↔ Bs con las 3 tasas a la vez. |
| **Nómina** | Registra empleados con sueldo en USD y calcula el pago en Bs con la tasa Promedio (o BCV/Binance si prefieres). Se guarda automáticamente. |
| **Lista de Precios** | Sube un Excel con columnas **Codigo, Nombre, Precio** (USD) y obtén los precios en Bs según BCV, Promedio y Binance. Descarga el resultado en Excel. Los precios se recalculan solos con cada actualización de tasa — se acabó editar el Excel a mano. |
| **Historial** | Gráfico de la evolución de las 3 tasas (se registra un punto cada hora). |

## Fuentes de datos

- **BCV**: scraping de la página oficial [bcv.org.ve](https://www.bcv.org.ve) (respaldo: [pydolarve.org](https://pydolarve.org)).
- **Binance P2P**: API pública de Binance — promedio entre la mediana de las ofertas de compra y de venta de USDT/VES (misma metodología que Exchange Monitor).
- Actualización automática **cada 1 hora** + botón "Actualizar" para hacerlo al instante.

## Estructura

```
server.js          Servidor Express (API + panel web)
lib/rates.js       Obtención de tasas BCV y Binance, caché e historial
public/            Interfaz web (HTML/CSS/JS)
data/              Datos guardados: historial, productos, empleados
ejemplo_precios.xlsx   Excel de ejemplo para probar la carga
```

## API (para integraciones)

- `GET /api/rates` — tasas actuales en JSON
- `POST /api/rates/refresh` — forzar actualización
- `GET /api/history` — historial horario
- `GET /api/productos` / `POST /api/productos/upload` / `GET /api/productos/export`
- `GET /api/empleados` / `POST /api/empleados`
