# SPIKE · Protocolo del huevo físico

Documento para el firmware `DinoAmber_ESP32` y para la app. El catálogo de efectos vive una sola vez en `src/egg/effects.json`; la app y el generador de firmware (`tools/gen-firmware.mjs`) leen ese archivo.

## 1. Hardware

| Pieza | Detalle |
| --- | --- |
| Placa | ESP32 `DinoAmber_ESP32` |
| Anillo | 12 LEDs RGB NeoPixel WS2812, datos en **GPIO18** |
| Botón ● amarillo | **GPIO25** (a GND, `INPUT_PULLUP`) |
| Botón ▲ azul | **GPIO26** |
| Botón ■ morado | **GPIO27** |
| Botón « ? » blanco | **GPIO13** |
| Sonido / vibración | Ninguno |
| Brillo máximo | **60 de 255** (`strip.setBrightness(60)`) |
| Destellos | Máximo **3 por segundo**. Ninguna luz gira alrededor del anillo |

La caja real usa **Bluetooth Serial clásico (SPP)** y también acepta **USB Serial a 115200 baudios**. El firmware BLE NUS de `firmware/spike_egg/` es el firmware antiguo del repo: no es el que está grabado en `DinoAmber_ESP32` y no hace falta reflashearlo.

## 2. Transportes

Todos los transportes llevan **una línea de texto UTF-8 terminada en `\n`**.

| Transporte | Cómo entra a la app | Cuándo usarlo |
| --- | --- | --- |
| USB Serial | Web Serial, 115200 | Cable USB. Es la opción más estable y no requiere emparejar |
| Bluetooth BLE | Web Bluetooth NUS | Solo si el firmware anuncia el servicio NUS `6E400001-…`. No sirve para SPP |
| Puente SPP | WebSocket local (`ws://localhost:8765` por defecto) | Bluetooth clásico `DinoAmber_ESP32`. Un programa local abre el SPP y reenvía las líneas |
| Simulador | `VirtualEgg` | Solo demostración/depuración. No aparece como opción normal |

**Limitación importante:** los navegadores no pueden abrir un socket Bluetooth SPP clásico. Por eso `DinoAmber_ESP32` no aparece en el selector de Web Bluetooth. Para la caja real usa USB o el puente.

El puente recibe y envía texto por WebSocket; puede mandar una línea por mensaje o varias separadas por `\n`. La URL se cambia en la pantalla de depuración y se guarda en `localStorage`.

## 3. Protocolo

### Caja → app

| Mensaje | Significado |
| --- | --- |
| `B:1` | Botón ● amarillo |
| `B:2` | Botón ▲ azul |
| `B:3` | Botón ■ morado |
| `B:Q` | Botón « ? » (no entendí) |
| `HB` | Latido cada **2 s** mientras hay app conectada |
| `HELLO:1.0` | La caja está lista y dice su versión |
| `PONG` | Respuesta a `PING` |
| `VER:1.0` | Respuesta a `VER` |
| `ST:<calor>,<efecto>,<brillo>` | Estado actual, por ejemplo `ST:5,OK,60` |
| `FXEND:<NOMBRE>` | El efecto terminó. Ejemplo `FXEND:LEVELUP` |
| `INFO:...` | Informativo; la app lo ignora |
| `ERR:CMD`, `ERR:FX`, `ERR:C` | Comando, efecto o color inválido |

### App → caja

| Mensaje | Significado |
| --- | --- |
| `H:<0-12>` | LEDs de calor encendidos. Ejemplo `H:5` |
| `C:<RRGGBB>` | Color base del módulo, hexadecimal sin `#`. Ejemplo `C:FF8001` |
| `FX:<NOMBRE>` | Reproduce un efecto. Ejemplo `FX:OK` |
| `FX:IDLE` | Detiene el efecto y vuelve al calor |
| `FX:PRESS` | Destello local de pulsación (máximo 3 por segundo) |
| `BR:<5-60>` | Brillo del anillo. La app no pasa de 60 |
| `INP:0` / `INP:1` | Botones deshabilitados / habilitados |
| `P:0` / `P:1` | Pausa / reanudar |
| `HELLO?` | Pregunta si la caja está lista |
| `PING` | Comprueba el enlace |
| `VER` | Pide la versión |
| `ST` | Pide el estado |
| `RST` | Reinicia la caja |
| `MODE:TEST` / `MODE:GAME` | Modo de prueba / modo juego |

### Handshake y enlace

1. Al conectar, la app envía `HELLO?`, `VER`, `ST`, `MODE:GAME`, `P:1` e `INP:0`.
2. Si la caja responde `HELLO:1.0`, la app marca el enlace como listo.
3. Si no responde `HELLO` en **1,5 s**, la app sigue igualmente: el firmware antiguo BLE NUS ignora los comandos desconocidos y funciona con `C:`/`H:`.
4. La app manda `PING` cada 4 s. Si pasan **6 s sin `HB` ni `PONG`**, considera perdido el enlace.
5. Al reconectar, la app reenvía `C:` y `H:` con el estado actual.

### Reglas de envío

- Máximo **10 comandos por segundo** y mínimo **100 ms** entre comandos (cola FIFO).
- No se repite `H:n` si el valor no cambió.
- No se repite `C:RRGGBB` si el color no cambió.
- Un acierto normal usa `FX:RAINBOW`; el Modo maestro terminado usa `FX:LEARNED` y luego `H:<nuevo>`.
- En `hatch` se usa `FX:HATCH`; al salir de esa pantalla la app manda `FX:IDLE`.
- Al cambiar de pantalla: `FX:IDLE` (cancela efectos retenidos) y después el `C:`/`H:` del nuevo estado.
- Al pausar o salir: `FX:IDLE` e `INP:0`. Al reanudar: `INP:1` y el `H:` actual.
- `FX:IDLE` también desbloquea un `HATCH` retenido en el firmware.

### Anillo base (H + C)

La app calcula el anillo según la pantalla; el firmware solo lo pinta.

- **Mapa:** `H = round(retos_completados_del_módulo / total_retos_módulo × 12)` y `C` = color del módulo. Es la barra de progreso circular.
- **Reto (`sign`/`guess`/`write`):** `H:12` y `C` = color del turno activo (padre `#45C1FF`, niño `#FF8001`).
- **Modo maestro:** `H:12` y `C` = lila `#E7B3FF`.
- **Otras pantallas:** `H:0` con el color del módulo.
- Un reto cuenta al acertar o al terminar el Modo maestro. El progreso no baja dentro del módulo.
- Al completar el módulo el mapa avanza al siguiente y el progreso vuelve a 0.

### Botones

- `B:1/2/3` equivalen a las opciones 1/2/3; `B:Q` equivale a «No entendí».
- Solo se aceptan cuando la pantalla espera respuesta y el adivinador es el del turno.
- En cualquier otro momento se ignoran y la app mantiene `INP:0`.
- Al terminar la tarjeta y mostrarse la pantalla de interacción, la app manda `INP:1`.
- En pausa, salida, tutorial, intro o cambio de turno: `INP:0`.
- La app ignora rebotes de botón a menos de **250 ms**.
- Cada respuesta física se registra en el CSV con origen `physical`; el simulador usa `virtual` y la UI/teclado `touch`.

## 4. Efectos

Se superponen al anillo base y, al terminar, el anillo vuelve a `H:`/`C:`. Catálogo único: `src/egg/effects.json`.

| Efecto | Cuándo | Qué hace |
| --- | --- | --- |
| `WAIT` | Sin conexión | Respiración lenta en azul claro (`#9FD8FF`), sin calor |
| `CONNECT` | Al conectar | El calor aparece con un fundido cálido |
| `PRESS` | Al pulsar un botón | Destello corto de todos los LEDs al 30 % |
| `TURN_N` | Empieza el turno del niño | Dos pulsos suaves naranja |
| `TURN_P` | Empieza el turno del padre | Dos pulsos suaves azules |
| `OK` | Acierto (legado) | LEDs nuevos de uno en uno en naranja cálido, con destello dorado |
| `CASI` | «¡Casi!» | Respiración lenta azul claro; el anillo base no baja y no hay rojo |
| `TEACH` | Modo maestro (legado) | Pulso lila lento |
| `LEARNED` | Fin del Modo maestro | Doble pulso: lila y luego dorado |
| `LEVELUP` | Pasar de nivel (legado) | Llena los 12 LEDs con el color del módulo, 3 pulsos y chispas |
| `RAINBOW` | Acierto o nivel completado | Arcoíris girando alrededor del anillo |
| `HATCH` | Eclosión | Relleno aleatorio progresivo de los 12 LEDs, chispas y retención final |
| `FINAL` | Al terminar todo | Chispas con los colores de los 5 módulos |

Colores de rol y módulo: niño `#FF8001` · padre `#45C1FF` · Modo maestro `#E7B3FF` · dorado `#FFD34D` · azul claro `#9FD8FF` · cálido `#FFB46B`.

## 5. App

- `src/egg/transport.ts`: interfaz `EggTransport` y errores.
- `src/egg/SerialTransport.ts`: Web Serial 115200.
- `src/egg/BleTransport.ts`: BLE NUS.
- `src/egg/BridgeTransport.ts`: WebSocket para SPP.
- `src/egg/HardwareEgg.ts`: protocolo, cola, handshake, heartbeat, botones y `FXEND`.
- `src/egg/EggDirector.ts`: traduce estados del juego al anillo base (progreso/turno) y dispara los efectos.
- `src/egg/manager.ts`: elige transporte y conserva la interfaz `EggDevice`.
- `src/egg/VirtualEgg.ts`: simulador; se conserva para demostración (`?demo=1`).

El resto de la app sigue usando `EggDevice`: `connect()`, `disconnect()`, `setHeat(0–12)`, `setColor(hex)`, `play(efecto)`, `onButton(cb)` y `onConnectionChange(cb)`.

### Depuración

En **Perfil**, mantén pulsado el avatar/logo durante **1,2 s**. La pantalla de depuración permite:

- Elegir transporte (incluido el simulador).
- Conectar y desconectar.
- Cambiar la URL del puente SPP.
- Enviar comandos manuales y comandos rápidos (`PING`, `HELLO?`, `ST`, `INP:0/1`, `H:6`, `C:FF8001`, `FX:OK`, `FX:RAINBOW`, `FX:IDLE`, `MODE:TEST`…).
- Ver el registro de líneas enviadas/recibidas y los errores.

## 6. Firmware

1. Arduino IDE con el paquete de placas **esp32**; placa «ESP32 Dev Module».
2. Librería **Adafruit NeoPixel**.
3. Para el firmware del repo (`firmware/spike_egg/`): abrir `spike_egg.ino` y subirlo.
4. Si se cambia `src/egg/effects.json`, ejecutar `node tools/gen-firmware.mjs` para regenerar `effects.h`.
5. Para `DinoAmber_ESP32` con SPP: usar el firmware que ya tiene grabado y conectarlo por USB o por el puente; no hace falta cambiar el firmware.
