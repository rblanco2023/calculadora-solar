# Calculadora solar aislada

Sitio estático que dimensiona sistemas solares aislados de la red (paneles, baterías, inversor y regulador MPPT) a partir de la ubicación y los consumos.

- `solar.js`: cálculos (radiación sobre plano inclinado con Liu-Jordan y Erbs, dimensionamiento). Funciones puras, se pueden probar con Node.
- `app.js`: interfaz. Usa la geocodificación de Open-Meteo y la climatología de NASA POWER, ambas gratuitas y sin clave.
- `config.js`: dirección del formulario que recibe los pedidos del informe completo.

No necesita compilación: se publica tal cual en GitHub Pages, Cloudflare Pages o Netlify.
