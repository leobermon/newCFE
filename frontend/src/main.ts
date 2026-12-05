import './assets/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'
// Registra el candado (manda el permiso en cada petición al backend).
import './services/acceso'

const app = createApp(App)

app.use(createPinia())
app.use(router)

app.mount('#app')
