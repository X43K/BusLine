# BusLine para conductores
<img src="https://github.com/X43K/BusLine/blob/b50cfc25a99dcae849427c22ef26cb108222ba1e/icons/logo.svg" alt="BusLine" width="125">

BusLine te ayuda a seguir tu ruta de autobús por Santiago: muestra el mapa, las
paradas **en el orden correcto** y te avisa visualmente cuando te acercas a una
parada o a un punto con aviso (`aa`). Funciona con mapa guardado en el móvil,
así que **sigue funcionando sin cobertura** después de la primera carga.

![Pantalla de BusLine con el mapa y la lista de paradas](captura-app.png)

![BusLine en una pantalla de móvil: solo las dos próximas paradas](captura-movil.png)

## 1. Instalar la app

- **Android (Chrome o Edge):** abre la web, menú del navegador → **Instalar aplicación**
  o **Añadir a pantalla de inicio**. También puedes tocar el botón **Instalar**.
- **iPhone/iPad (Safari):** botón **Compartir** → **Añadir a pantalla de inicio**.

Aparecerá como una app más, a pantalla completa. La primera vez necesitas conexión.

## 2. Entrar

Al abrirla verás la pantalla de acceso. Escribe el **nombre que te dio el
administrador** y tu **contraseña**, y toca **Entrar**.

- Si te equivocas 3 veces seguidas, el usuario se bloquea (`active: 0` en
  `users.json`). Pide al administrador que te desbloquee (`active: 1` y
  `failed: 0`); él es el único que puede hacerlo.
- Tu nombre no aparece en texto plano en los archivos de la web: se guarda como
  un código (hash). Aun así, no compartas tu contraseña.

Para cambiar tu contraseña: toca tu nombre arriba a la derecha → **Mi perfil** →
escribe la contraseña actual y la nueva (mínimo 8 caracteres).

## 3. Elegir tu ruta

Arriba verás dos desplegables:

- **Línea:** por ejemplo `1`, `1A` o `C1`.
- **Sentido:** la ruta en un sentido o en el contrario (por ejemplo «Ida» o «Regreso»).

Tu selección queda guardada en tu móvil: al volver a abrir la app, sigues en la
misma línea y sentido. Cada conductor tiene su propia guía: lo que haces tú no
cambia lo que ve otro conductor.

En la pantalla del móvil los botones se acortan (`L C1`, botón `↻` para
actualizar) y la lista solo muestra **la parada actual y la siguiente** para no
tapar el mapa. Toca **Ver todas** si quieres consultar el resto.

## 4. Conducir con la guía

1. Toca **Iniciar seguimiento** y permite el uso de la ubicación.
2. La app muestra **SIGUIENTE PARADA** con el nombre y la distancia.
3. Al acercarte a menos de **150 m**, aparece una **foto de ayuda** para reconocer
   el lugar. Se cierra sola o con la `×`.
4. En los puntos de aviso verás **AVISO: descripción** con su foto debajo.
5. La siguiente parada **no aparece hasta que superas la anterior**. Si ya pasaste
   una parada y la guía no avanza, toca **Ya pasada →**.
6. Toca **Ver ruta** para encuadrar el recorrido completo en el mapa.

> La guía es **solo visual**: no hay voz. El navegador deja de localizar si cierras
> la app o apagas la pantalla, así que mantenla abierta mientras conduces.

## 5. Avisos y aspecto

- La pestaña **Avisos** muestra las incidencias de tu línea.
- El botón **🌙 / ☀️** cambia entre tema claro y oscuro.
- El botón **Actualizar** descarga cambios de rutas, avisos y fotos cuando hay conexión.

## Sin cobertura

Una vez descargados el mapa, las rutas, los avisos y las fotos, la app funciona en
túnel. Si al abrirla no hay señal, usa igualmente la última ruta guardada. La
primera vez y los cambios nuevos sí necesitan conexión.

## ¿Necesitas ayuda?

Si no puedes entrar, te has bloqueado o necesitas otro usuario, habla con el
administrador de BusLine.
