// app.js - VERSIÓN ESTABLE
const protocol = window.location.protocol;
const hostname = window.location.hostname;
const port = window.location.port;

// Construir API_URL: usar puerto solo si no es estándar (80/443) y no es localhost con puerto específico
let API_URL;
if (hostname === 'localhost' || hostname === '127.0.0.1') {
    // En local siempre usar puerto 5000
    API_URL = `${protocol}//${hostname}:5000`;
} else {
    // En producción (túnel ngrok/cloudflare), usar el mismo host sin puerto
    API_URL = `${protocol}//${hostname}${port ? ':' + port : ''}`;
}

console.log('=== DEBUG INFO ===');
console.log('Protocol:', protocol);
console.log('Hostname:', hostname);
console.log('Port:', port);
console.log('API URL final:', API_URL);
console.log('==================');

let stocksData = [];
let carrito = [];
let currentUser = null;  // Usuario actual con rol
let propuestasHabilitadas = true;  // Control de funcionalidad de propuestas
let gridConImagenes = false;  // Control de imágenes en tabla/tarjetas (desactivado por defecto)
let firmaHabilitada = false;  // Control de funcionalidad de firma de propuestas
let whatsappConfig = { habilitado: false, numero: null };  // Configuración de WhatsApp
let busquedaVozHabilitada = false;  // Control de funcionalidad de búsqueda por voz
let mostrarPrecios = false;  // Control de visualización de precios de artículos
let columnasOpcionales = ['color'];  // Columnas opcionales visibles (color y tipo_producto)
let csrfToken = null;  // Token CSRF para protección contra ataques
let favoritosSet = new Set();  // Set de claves compuestas favoritos "codigo|calidad|tono|calibre|pallet|caja"
let favoritosHabilitados = true;  // VISIBLE_FAVORITOS: si esta apagado no se pinta el corazon

// Helper: genera clave serializada para un favorito
function favKey(item) {
    return [
        (item.codigo || '').trim(),
        (item.calidad || '').trim(),
        (item.tono || '').trim(),
        (item.calibre || '').trim(),
        (item.pallet || '').trim(),
        (item.caja || '').trim()
    ].join('|');
}

// ==================== PAGINACIÓN BACKEND ====================
let paginacionBackend = {
    habilitado: false,   // Si usar paginación backend (solo para grid sin imágenes)
    limite: 50,          // Registros por página
    total: 0,            // Total de registros
    pages: 1             // Total de páginas
};

// ==================== ORDENACIÓN Y FILTROS DE COLUMNAS ====================
let ordenActual = {
    columna: 'codigo',   // Columna actual de ordenación
    direccion: 'ASC'     // ASC o DESC
};

// Filtros acumulativos estilo WorkWithPlus (array de objetos {columna, operador, valor})
let filtrosColumna = [];

// Popup de filtro actualmente abierto
let popupFiltroAbierto = null;

// Operadores disponibles para columnas de texto
const operadoresTexto = [
    { key: 'contains', label: 'Contiene', negativo: false },
    { key: 'not_contains', label: 'No contiene', negativo: true },
    { key: 'eq', label: 'Igual a', negativo: false },
    { key: 'neq', label: 'No igual a', negativo: true },
    { key: 'starts', label: 'Empieza por', negativo: false },
    { key: 'not_starts', label: 'No empieza por', negativo: true },
    { key: 'ends', label: 'Termina en', negativo: false },
    { key: 'not_ends', label: 'No termina en', negativo: true }
];

// Operadores disponibles para columnas numéricas
const operadoresNumero = [
    { key: 'eq', label: 'Igual a', negativo: false },
    { key: 'neq', label: 'Diferente de', negativo: true },
    { key: 'gt', label: 'Mayor que', negativo: false },
    { key: 'gte', label: 'Mayor o igual', negativo: false },
    { key: 'lt', label: 'Menor que', negativo: false },
    { key: 'lte', label: 'Menor o igual', negativo: false },
    { key: 'between', label: 'Entre', negativo: false, rango: true },
    { key: 'not_between', label: 'No entre', negativo: true, rango: true }
];

// Filtros guardados (se cargan de localStorage)
let filtrosGuardados = JSON.parse(localStorage.getItem('filtrosGuardados') || '[]');

// Columnas disponibles para filtrar con su tipo
const columnasFiltrables = [
    { key: 'codigo', label: 'Código', tipo: 'texto' },
    { key: 'descripcion', label: 'Descripción', tipo: 'texto' },
    { key: 'formato', label: 'Formato', tipo: 'texto' },
    { key: 'serie', label: 'Serie', tipo: 'texto' },
    { key: 'color', label: 'Color', tipo: 'texto' },
    { key: 'calidad', label: 'Calidad', tipo: 'texto' },
    { key: 'tono', label: 'Tono', tipo: 'texto' },
    { key: 'calibre', label: 'Calibre', tipo: 'texto' },
    { key: 'tipo_producto', label: 'Tipo Producto', tipo: 'texto' },
    { key: 'existencias', label: 'Existencias', tipo: 'numero' }
];

// Para compatibilidad con panel lateral (filtros simples)
let filtrosActivos = [];

// ==================== COLUMNAS ARRASTRABLES ====================
// Orden de columnas (persistido en localStorage)
let ordenColumnas = ['codigo', 'descripcion', 'formato', 'tipo_producto', 'serie', 'color', 'calidad', 'tono', 'calibre', 'existencias'];
let columnaArrastrada = null;

// Cargar orden de columnas desde localStorage
function cargarOrdenColumnas() {
    const saved = localStorage.getItem('columnOrder');
    if (saved) {
        try {
            ordenColumnas = JSON.parse(saved);
        } catch (e) {
            console.warn('Error al cargar orden de columnas:', e);
        }
    }
}

// Guardar orden de columnas en localStorage
function guardarOrdenColumnas() {
    localStorage.setItem('columnOrder', JSON.stringify(ordenColumnas));
}

// ==================== REDIMENSIONADO DE COLUMNAS ====================
let anchoColumnas = {};  // {columna: anchoEnPixeles}
let resizeState = null;  // Estado durante el resize

// Cargar anchos de columnas desde localStorage
function cargarAnchoColumnas() {
    const saved = localStorage.getItem('columnWidths');
    if (saved) {
        try {
            anchoColumnas = JSON.parse(saved);
        } catch (e) {
            console.warn('Error al cargar anchos de columnas:', e);
        }
    }
}

// Guardar anchos de columnas en localStorage
function guardarAnchoColumnas() {
    localStorage.setItem('columnWidths', JSON.stringify(anchoColumnas));
}

// Iniciar resize de columna
function iniciarResize(e, columna) {
    e.preventDefault();
    e.stopPropagation();

    const th = e.target.closest('th');
    const startX = e.clientX;
    const startWidth = th.offsetWidth;

    resizeState = {
        columna,
        th,
        startX,
        startWidth
    };

    // Añadir listeners temporales
    document.addEventListener('mousemove', duranteResize);
    document.addEventListener('mouseup', finalizarResize);

    // Añadir clase visual
    th.classList.add('resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
}

function duranteResize(e) {
    if (!resizeState) return;

    const diff = e.clientX - resizeState.startX;
    const newWidth = Math.max(60, resizeState.startWidth + diff);  // Mínimo 60px

    resizeState.th.style.width = `${newWidth}px`;
    resizeState.th.style.minWidth = `${newWidth}px`;
}

function finalizarResize(e) {
    if (!resizeState) return;

    // Guardar nuevo ancho
    const finalWidth = resizeState.th.offsetWidth;
    anchoColumnas[resizeState.columna] = finalWidth;
    guardarAnchoColumnas();

    // Limpiar estado
    resizeState.th.classList.remove('resizing');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';

    document.removeEventListener('mousemove', duranteResize);
    document.removeEventListener('mouseup', finalizarResize);

    resizeState = null;
}

// Exponer función de resize
window.iniciarResize = iniciarResize;

// Funciones de Drag & Drop para columnas
function iniciarArrastre(e, columna) {
    columnaArrastrada = columna;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', columna);
    e.target.closest('th').classList.add('dragging');
}

function permitirSoltar(e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
}

function entrarArrastre(e) {
    e.preventDefault();
    const th = e.target.closest('th');
    if (th && !th.classList.contains('dragging')) {
        th.classList.add('drag-over');
    }
}

function salirArrastre(e) {
    const th = e.target.closest('th');
    if (th) {
        th.classList.remove('drag-over');
    }
}

function soltarColumna(e, columnaDestino) {
    e.preventDefault();

    // Limpiar clases visuales
    document.querySelectorAll('.sortable-th').forEach(th => {
        th.classList.remove('dragging', 'drag-over');
    });

    if (!columnaArrastrada || columnaArrastrada === columnaDestino) {
        columnaArrastrada = null;
        return;
    }

    // Reordenar array
    const indexOrigen = ordenColumnas.indexOf(columnaArrastrada);
    const indexDestino = ordenColumnas.indexOf(columnaDestino);

    if (indexOrigen === -1 || indexDestino === -1) {
        columnaArrastrada = null;
        return;
    }

    ordenColumnas.splice(indexOrigen, 1);
    ordenColumnas.splice(indexDestino, 0, columnaArrastrada);

    console.log(`📊 Columnas reordenadas: ${ordenColumnas.join(' → ')}`);

    guardarOrdenColumnas();
    columnaArrastrada = null;

    // Regenerar tabla con nuevo orden
    mostrarTabla(stocksData);
}

function finalizarArrastre(e) {
    document.querySelectorAll('.sortable-th').forEach(th => {
        th.classList.remove('dragging', 'drag-over');
    });
    columnaArrastrada = null;
}

// Exponer funciones a window para onclick
window.iniciarArrastre = iniciarArrastre;
window.permitirSoltar = permitirSoltar;
window.entrarArrastre = entrarArrastre;
window.salirArrastre = salirArrastre;
window.soltarColumna = soltarColumna;
window.finalizarArrastre = finalizarArrastre;

// ==================== CSRF TOKEN ====================

// Obtener CSRF token del servidor
async function obtenerCsrfToken() {
    try {
        const response = await fetch(`${API_URL}/api/csrf-token`, { credentials: 'include' });
        if (response.ok) {
            const data = await response.json();
            csrfToken = data.csrf_token;
            localStorage.setItem('csrf_token', csrfToken);
            console.log('🔐 CSRF token obtenido');
        }
    } catch (e) {
        console.error('Error obteniendo CSRF token:', e);
    }
}

// Fetch con CSRF token automático para métodos mutantes
async function fetchWithCsrf(url, options = {}) {
    // Añadir CSRF token a métodos que modifican datos
    if (['POST', 'PUT', 'DELETE'].includes(options.method)) {
        options.headers = {
            ...options.headers,
            'X-CSRF-Token': csrfToken
        };
    }
    options.credentials = 'include';
    const response = await fetch(url, options);
    // Detectar error de conexión a BD del cliente
    if (response.status === 503) {
        try {
            const clone = response.clone();
            const data = await clone.json();
            if (data.error === 'database_connection') {
                showDatabaseConnectionError();
            }
        } catch (e) { /* ignore parse errors */ }
    }
    return response;
}


// ==================== FAVORITOS ====================

async function cargarFavoritos(stocks) {
    if (!favoritosHabilitados) return;
    try {
        const empresaId = localStorage.getItem('empresa_id') || '1';
        // Enviar items con los 6 campos de la clave compuesta
        const items = stocks.map(s => ({
            codigo: s.codigo || '',
            calidad: s.calidad || '',
            tono: s.tono || '',
            calibre: s.calibre || '',
            pallet: s.pallet || '',
            caja: s.caja || ''
        }));
        const response = await fetch(`${API_URL}/api/favoritos/check-batch?empresa_id=${empresaId}`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items })
        });
        if (response.ok) {
            const data = await response.json();
            favoritosSet = new Set(data.favoritos || []);
            // Actualizar iconos de corazón en el DOM
            document.querySelectorAll('.fav-heart').forEach(btn => {
                const key = btn.getAttribute('data-fav-key');
                const isActive = favoritosSet.has(key);
                btn.classList.toggle('fav-active', isActive);
                const svg = btn.querySelector('svg');
                if (svg) svg.setAttribute('fill', isActive ? 'currentColor' : 'none');
            });
        }
    } catch (e) {
        console.warn('No se pudieron cargar favoritos:', e);
    }
}

async function toggleFavorito(itemJson, event) {
    if (event) { event.stopPropagation(); event.preventDefault(); }
    const item = typeof itemJson === 'string' ? JSON.parse(itemJson) : itemJson;
    const key = favKey(item);
    try {
        const empresaId = localStorage.getItem('empresa_id') || '1';
        const response = await fetchWithCsrf(`${API_URL}/api/favoritos/toggle?empresa_id=${empresaId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                codigo: item.codigo,
                calidad: item.calidad || '',
                tono: item.tono || '',
                calibre: item.calibre || '',
                pallet: item.pallet || '',
                caja: item.caja || ''
            })
        });
        if (response.ok) {
            const data = await response.json();
            if (data.is_favorite) {
                favoritosSet.add(key);
                UIFeedback.toast(t('favorites.added'), 'success');
            } else {
                favoritosSet.delete(key);
                UIFeedback.toast(t('favorites.removed'), 'info');
            }
            // Actualizar todos los iconos de corazón en el DOM con la misma clave
            document.querySelectorAll(`.fav-heart[data-fav-key="${CSS.escape(key)}"]`).forEach(btn => {
                btn.classList.toggle('fav-active', data.is_favorite);
                const svg = btn.querySelector('svg');
                if (svg) svg.setAttribute('fill', data.is_favorite ? 'currentColor' : 'none');
            });
        } else {
            const errData = await response.json().catch(() => ({}));
            console.error('Error toggle favorito:', response.status, errData);
            UIFeedback.toast(errData.error || t('common.error'), 'error');
        }
    } catch (e) {
        console.error('Error toggle favorito:', e);
        UIFeedback.toast(t('common.error'), 'error');
    }
}
window.toggleFavorito = toggleFavorito;

function getHeartIcon(stock) {
    if (!favoritosHabilitados) return '';
    const key = favKey(stock);
    const isActive = favoritosSet.has(key);
    const esc = s => (s || '').replace(/&/g,'&amp;').replace(/"/g,'&quot;');
    return `<button data-accion="favorito" class="fav-heart ${isActive ? 'fav-active' : ''}" data-fav-key="${key}" data-fav-codigo="${esc(stock.codigo)}" data-fav-calidad="${esc(stock.calidad)}" data-fav-tono="${esc(stock.tono)}" data-fav-calibre="${esc(stock.calibre)}" data-fav-pallet="${esc(stock.pallet)}" data-fav-caja="${esc(stock.caja)}" onclick="toggleFavoritoFromBtn(this, event)" title="${t('favorites.toggle')}">
        <svg viewBox="0 0 24 24" fill="${isActive ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
        </svg>
    </button>`;
}

function toggleFavoritoFromBtn(btn, event) {
    const item = {
        codigo: btn.getAttribute('data-fav-codigo') || '',
        calidad: btn.getAttribute('data-fav-calidad') || '',
        tono: btn.getAttribute('data-fav-tono') || '',
        calibre: btn.getAttribute('data-fav-calibre') || '',
        pallet: btn.getAttribute('data-fav-pallet') || '',
        caja: btn.getAttribute('data-fav-caja') || ''
    };
    toggleFavorito(item, event);
}
window.toggleFavoritoFromBtn = toggleFavoritoFromBtn;

// Paginación (solo cuando gridConImagenes está activo)
let paginaActual = 1;
let itemsPorPagina = 20;
let totalItems = 0;
let allStocksData = [];  // Todos los datos sin paginar

// ==================== TEMA CLARO/OSCURO ====================

// Cargar tema guardado
function loadTheme() {
    // Los temas custom no soportan dark mode: se fuerza claro sin pisar la
    // preferencia guardada del usuario (si vuelve a un tema estandar, se respeta)
    const colorTheme = document.documentElement.getAttribute('data-color-theme');
    if (window.ThemeInit && window.ThemeInit.isCustomTheme(colorTheme)) {
        document.documentElement.setAttribute('data-theme', 'light');
        return;
    }
    const savedTheme = localStorage.getItem('theme') || 'dark';
    applyTheme(savedTheme);
}

// Aplicar tema
function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);

    // Actualizar switch y icono
    const themeSwitch = document.getElementById('theme-switch');
    const themeIcon = document.getElementById('theme-icon');

    if (themeSwitch) {
        themeSwitch.checked = theme === 'dark';
    }
    if (themeIcon) {
        themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
    }

    localStorage.setItem('theme', theme);
}

// Alternar tema
function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    applyTheme(newTheme);
}

// ==================== LOGO DINÁMICO POR EMPRESA ====================

// Aplicar tema de color
function applyColorTheme(tema) {
    // Delega en theme-init.js (unico punto de aplicacion de tema): aplica ademas
    // el CSS critico, la tipografia y el modo claro forzado de los temas custom.
    // Sin esto, en primera visita quedaba una mezcla del tema anterior.
    if (window.ThemeInit) {
        window.ThemeInit.applyColorTheme(tema);
        return;
    }
    // Fallback defensivo por si theme-init.js no cargo
    const themes = {
        'rubi': { primary: '#FF4338', primaryDark: '#D32F2F', primaryLight: '#FF6B6B' },
        'zafiro': { primary: '#2196F3', primaryDark: '#1565C0', primaryLight: '#64B5F6' },
        'esmeralda': { primary: '#4CAF50', primaryDark: '#2E7D32', primaryLight: '#81C784' },
        'amatista': { primary: '#9C27B0', primaryDark: '#6A1B9A', primaryLight: '#BA68C8' },
        'ambar': { primary: '#FF9800', primaryDark: '#E65100', primaryLight: '#FFB74D' },
        'grafito': { primary: '#607D8B', primaryDark: '#37474F', primaryLight: '#90A4AE' },
        'corporativo': { primary: '#1a365d', primaryDark: '#0d1b2a', primaryLight: '#2c5282' },
        'ejecutivo': { primary: '#2d3748', primaryDark: '#1a202c', primaryLight: '#4a5568' },
        'oceano': { primary: '#0077b6', primaryDark: '#023e8a', primaryLight: '#0096c7' },
        'bosque': { primary: '#2d6a4f', primaryDark: '#1b4332', primaryLight: '#40916c' },
        'vino': { primary: '#722f37', primaryDark: '#4a1c23', primaryLight: '#a4343a' },
        'medianoche': { primary: '#1e3a5f', primaryDark: '#0d1b2a', primaryLight: '#2e5077' },
        'titanio': { primary: '#4a5568', primaryDark: '#2d3748', primaryLight: '#718096' },
        'bronce': { primary: '#8b5a2b', primaryDark: '#5c3d1e', primaryLight: '#a0522d' },
        'elegante': { primary: '#FF4438', primaryDark: '#1a1a1a', primaryLight: '#FF6B5B' },
        'cristacer': { primary: '#1a1a1a', primaryDark: '#000000', primaryLight: '#444444' },
        'rocanet': { primary: '#61a229', primaryDark: '#4e8221', primaryLight: '#7bc043' }
    };

    if (!themes[tema]) {
        tema = 'rubi';
    }

    const colors = themes[tema];
    document.documentElement.setAttribute('data-color-theme', tema);
    localStorage.setItem('colorTheme', tema);

    // Aplicar colores directamente en el elemento HTML (máxima prioridad)
    document.documentElement.style.setProperty('--primary', colors.primary, 'important');
    document.documentElement.style.setProperty('--primary-dark', colors.primaryDark, 'important');
    document.documentElement.style.setProperty('--primary-light', colors.primaryLight, 'important');

    console.log(`🎨 Tema de color aplicado: ${tema}`);
}

// Obtener connection (de localStorage o del servidor)
async function obtenerConnection() {
    let connection = localStorage.getItem('connection');
    if (connection) {
        return connection;
    }

    // No hay en localStorage, obtener del servidor (configuración por defecto)
    try {
        const response = await fetch(`${API_URL}/api/default-connection`);
        if (response.ok) {
            const data = await response.json();
            if (data.connection) {
                localStorage.setItem('connection', data.connection);
                console.log(`Usando connection por defecto del servidor: ${data.connection}`);
                return data.connection;
            }
        }
    } catch (error) {
        console.error('Error obteniendo connection por defecto:', error);
    }

    return null;
}

// Cargar logo y favicon de la empresa desde la BD
// Usa 'connection' (empresa_cli_id) porque el endpoint necesita conectar a la BD del cliente
async function cargarLogoEmpresa() {
    const connection = await obtenerConnection();
    if (!connection) {
        console.warn('No hay connection disponible, usando valores por defecto');
        applyColorTheme('rubi');
        return;
    }
    // Seleccionar todos los elementos de logo (clase .logo y #header-logo)
    const logoElements = document.querySelectorAll('.logo, #header-logo');

    try {
        // Obtener configuración completa del logo (incluye invertir_logo y tema)
        const configResponse = await fetch(`${API_URL}/api/empresa/${connection}/config`);
        const config = await configResponse.json();

        // Aplicar tema de color
        applyColorTheme(config.tema || 'rubi');

        // Determinar el filtro CSS según la configuración de invertir_logo
        const invertirFilter = config.invertir_logo ? 'brightness(0) invert(1)' : 'none';

        if (config.tiene_logo) {
            // Cargar logo desde la API con timestamp para evitar caché
            const logoUrl = `${API_URL}/api/empresa/${connection}/logo?t=${Date.now()}`;
            // Guardar URL base en localStorage para otras páginas (registro, verificación)
            localStorage.setItem('logoUrl', `${API_URL}/api/empresa/${connection}/logo`);

            logoElements.forEach(el => {
                el.src = logoUrl;
                el.style.filter = invertirFilter;
                el.style.visibility = 'visible';
            });

            // Cargar favicon si existe y guardar en localStorage para otras páginas
            if (config.tiene_favicon) {
                const faviconUrl = `${API_URL}/api/empresa/${connection}/favicon`;
                localStorage.setItem('faviconUrl', faviconUrl);
                let faviconLink = document.querySelector("link[rel='icon']");
                if (!faviconLink) {
                    faviconLink = document.createElement('link');
                    faviconLink.rel = 'icon';
                    document.head.appendChild(faviconLink);
                }
                faviconLink.href = faviconUrl;
            } else {
                localStorage.removeItem('faviconUrl');
            }

            console.log(`Logo cargado desde BD para connection ${connection}, invertir: ${config.invertir_logo}`);
        } else {
            // Usar logo por defecto con filtro de inversión (para headers)
            localStorage.removeItem('logoUrl');
            logoElements.forEach(el => {
                el.src = 'assets/logo.svg';
                el.style.filter = 'brightness(0) invert(1)';
                el.style.visibility = 'visible';
            });
            console.log(`No hay logo en BD para connection ${connection}, usando default con inversión`);
        }

        // Guardar configuración de inversión en localStorage para otras páginas
        localStorage.setItem('logoInvert', config.invertir_logo ? 'true' : 'false');

    } catch (error) {
        console.log('Error al cargar logo:', error);
        // En caso de error, mostrar logo por defecto con inversión y tema rubi
        applyColorTheme('rubi');
        logoElements.forEach(el => {
            el.src = 'assets/logo.svg';
            el.style.filter = 'brightness(0) invert(1)';
            el.style.visibility = 'visible';
        });
    }

    // Cargar nombre de la empresa
    try {
        const response = await fetch(`${API_URL}/api/empresa/current`);
        if (response.ok) {
            const data = await response.json();
            if (data.empresa && data.empresa.nombre) {
                localStorage.setItem('companyName', data.empresa.nombre);
                const headerName = document.getElementById('header-company-name');
                if (headerName) {
                    headerName.textContent = data.empresa.nombre;
                    headerName.style.display = 'block';
                    document.title = `${data.empresa.nombre} - Gestión de Stocks`;
                }
            }
        }
    } catch (e) {
        console.log('Error cargando nombre empresa:', e);
    }
}

// Exponer función globalmente
window.toggleTheme = toggleTheme;

// Cargar tema inmediatamente para evitar flash
loadTheme();

// ==================== MULTI-EMPRESA ====================

// Obtener empresa_id del localStorage (OBLIGATORIO)
function getEmpresaId() {
    const empresaId = localStorage.getItem('empresa_id');
    if (!empresaId) {
        console.error('ERROR: No hay empresa_id en localStorage');
        return null;
    }
    console.log(`📍 Empresa actual: ${empresaId}`);
    return empresaId;
}

// Agregar empresa_id a los parámetros de búsqueda
function addEmpresaToParams(params) {
    const empresaId = getEmpresaId();
    if (empresaId) {
        params.append('empresa', empresaId);
    }
    return params;
}

// Mostrar error crítico cuando falta el parámetro connection
function showCriticalError() {
    document.body.innerHTML = `
        <div style="display: flex; align-items: center; justify-content: center; min-height: 100vh; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;">
            <div style="background: white; padding: 3rem; border-radius: 12px; box-shadow: 0 10px 40px rgba(0,0,0,0.2); max-width: 500px; text-align: center;">
                <div style="font-size: 4rem; margin-bottom: 1rem;">⚠️</div>
                <h1 style="color: #333; margin-bottom: 1rem; font-size: 1.5rem;">Sesión Inválida</h1>
                <p style="color: #666; margin-bottom: 1.5rem; line-height: 1.6;">
                    No se ha detectado una conexión válida para esta sesión.
                </p>
                <p style="color: #999; font-size: 0.9rem; margin-bottom: 1.5rem;">
                    Por favor, inicie sesión desde la URL correcta con el parámetro <strong>connection</strong>.
                </p>
                <a href="/login" style="display: inline-block; background: #667eea; color: white; padding: 0.75rem 2rem; border-radius: 6px; text-decoration: none; font-weight: 500;">
                    Ir a Login
                </a>
            </div>
        </div>
    `;
}

// ==================== PROPUESTAS ====================

// Verificar si las propuestas están habilitadas
// Guarda en cache si un menu va visible y lo aplica al momento.
// El ocultado real lo pone theme-init.js desde <head> en la siguiente carga.
async function cacheMenuVisibility(endpoint, flagKey) {
    try {
        const resp = await fetch(`${API_URL}/api/parametros/${endpoint}`, { credentials: 'include' });
        if (!resp.ok) return;
        const data = await resp.json();
        const visible = data.habilitado !== false;
        if (window.ThemeInit && ThemeInit.setMenuVisible) {
            ThemeInit.setMenuVisible(flagKey, visible);
        }
        // Favoritos apaga ademas el corazon de la rejilla, las tarjetas y el detalle
        if (flagKey === 'visibleFavoritos') favoritosHabilitados = visible;
    } catch (e) {}
}

async function verificarPropuestasHabilitadas() {
    try {
        const empresaId = localStorage.getItem('empresa_id') || '1';
        const response = await fetch(`${API_URL}/api/parametros/propuestas-habilitadas?empresa_id=${empresaId}`);
        const data = await response.json();
        propuestasHabilitadas = data.habilitado;
        console.log(`📋 Propuestas habilitadas: ${propuestasHabilitadas}`);

        // Ocultar/mostrar elementos según el estado
        aplicarEstadoPropuestas();

        return propuestasHabilitadas;
    } catch (error) {
        console.error('Error al verificar propuestas:', error);
        // Por defecto, habilitar propuestas si hay error
        propuestasHabilitadas = true;
        return true;
    }
}

// Verificar si la firma de propuestas está habilitada
async function verificarFirmaHabilitada() {
    try {
        const empresaId = localStorage.getItem('empresa_id') || '1';
        const response = await fetch(`${API_URL}/api/parametros/firma-habilitada?empresa_id=${empresaId}`);
        const data = await response.json();
        firmaHabilitada = data.habilitado;
        console.log(`✍️ Firma habilitada: ${firmaHabilitada}`);
        return firmaHabilitada;
    } catch (error) {
        console.error('Error al verificar firma:', error);
        // Por defecto, deshabilitar firma si hay error
        firmaHabilitada = false;
        return false;
    }
}

// ==================== BÚSQUEDA POR VOZ ====================

async function verificarBusquedaVozHabilitada() {
    try {
        const empresaId = localStorage.getItem('empresa_id') || '1';
        const resp = await fetch(`${API_URL}/api/parametros/busqueda-voz-habilitada?empresa_id=${empresaId}`);
        const data = await resp.json();
        busquedaVozHabilitada = data.habilitado;
        const wrapper = document.getElementById('voice-search-wrapper');
        if (wrapper) wrapper.style.display = busquedaVozHabilitada ? '' : 'none';
        if (busquedaVozHabilitada) inicializarTooltipVoz();
        console.log(`🎤 Búsqueda por voz habilitada: ${busquedaVozHabilitada}`);
        return busquedaVozHabilitada;
    } catch (e) {
        console.error('Error al verificar búsqueda por voz:', e);
        busquedaVozHabilitada = false;
        return false;
    }
}

function inicializarTooltipVoz() {
    const btn = document.getElementById('btn-voice-search');
    const tooltip = document.getElementById('voice-help-tooltip');
    if (!btn || !tooltip) return;

    let hideTimeout;

    btn.addEventListener('mouseenter', () => {
        if (btn.classList.contains('listening')) return;
        tooltip.innerHTML = `
            <h4>${t('voice.helpTitle') || 'Comandos de voz'}</h4>
            <p style="margin:0 0 6px;font-weight:500">${t('voice.helpExamples') || 'Ejemplos:'}</p>
            <ul>
                <li><code>${t('voice.helpEx1') || '"ARES BEIGE 75x120"'}</code></li>
                <li><code>${t('voice.helpEx2') || '"Tienes stock del MILANO"'}</code></li>
                <li><code>${t('voice.helpEx3') || '"Busca GRIS primera calidad"'}</code></li>
                <li><code>${t('voice.helpEx4') || '"PORCELÁNICO 60x60"'}</code></li>
            </ul>
            <p style="margin:6px 0 0;font-style:italic;color:var(--text-light)">${t('voice.helpTip') || 'Di el nombre, formato, color o calidad del producto'}</p>
        `;
        tooltip.style.display = 'block';
        clearTimeout(hideTimeout);
    });

    btn.addEventListener('mouseleave', () => {
        hideTimeout = setTimeout(() => { tooltip.style.display = 'none'; }, 200);
    });

    tooltip.addEventListener('mouseenter', () => clearTimeout(hideTimeout));
    tooltip.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; });

    // Móvil: cerrar al tocar fuera del tooltip
    document.addEventListener('touchstart', (e) => {
        if (tooltip.style.display === 'block' && !tooltip.contains(e.target) && !btn.contains(e.target)) {
            tooltip.style.display = 'none';
        }
    });
}

function iniciarBusquedaVoz() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        UIFeedback.toast(t('voice.notSupported') || 'Tu navegador no soporta reconocimiento de voz', 'warning');
        return;
    }

    const recognition = new SpeechRecognition();
    const lang = (typeof I18n !== 'undefined' && I18n.currentLang) || 'es';
    recognition.lang = lang === 'en' ? 'en-US' : lang === 'fr' ? 'fr-FR' : 'es-ES';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    const btn = document.getElementById('btn-voice-search');
    btn.classList.add('listening');

    recognition.onresult = (event) => {
        const texto = event.results[0][0].transcript;
        console.log('🎤 Voz detectada:', texto);
        btn.classList.remove('listening');
        procesarBusquedaVoz(texto);
    };

    recognition.onerror = (event) => {
        btn.classList.remove('listening');
        if (event.error !== 'aborted' && event.error !== 'no-speech') {
            UIFeedback.toast(t('voice.error') || 'Error en reconocimiento de voz', 'error');
        }
    };

    recognition.onend = () => {
        btn.classList.remove('listening');
        const tooltip = document.getElementById('voice-help-tooltip');
        if (tooltip) tooltip.style.display = 'none';
    };
    recognition.start();
}

function procesarBusquedaVoz(texto) {
    // Mostrar toast con lo que se reconoció
    mostrarToastVoz(texto);

    // 1. Normalizar: mayúsculas, quitar prefijos comunes
    let limpio = texto.toUpperCase().trim();
    // Quitar signos de interrogación y exclamación
    limpio = limpio.replace(/[¿?¡!]/g, '').trim();
    const prefijos = [
        'TIENES STOCK DE', 'TIENES STOCK DEL', 'HAY STOCK DE', 'HAY STOCK DEL',
        'QUÉ ES ESTO DE', 'QUE ES ESTO DE', 'QUÉ HAY DE', 'QUE HAY DE',
        'BUSCA', 'BUSCAR', 'BUSCA EL', 'QUIERO', 'QUIERO VER',
        'MUÉSTRAME', 'MUESTRAME', 'DAME', 'NECESITO', 'ENSÉÑAME', 'ENSEÑAME',
        'DO YOU HAVE', 'SEARCH FOR', 'SEARCH', 'FIND', 'SHOW ME', 'I NEED',
        'CHERCHE', 'CHERCHER', 'MONTRE MOI', 'MONTREZ MOI'
    ];
    for (const p of prefijos) {
        if (limpio.startsWith(p + ' ')) {
            limpio = limpio.substring(p.length).trim();
            break;
        }
    }

    // Eliminar stop words (artículos, preposiciones, etc.)
    const stopWords = ['DE', 'DEL', 'LA', 'EL', 'LAS', 'LOS', 'UN', 'UNA', 'EN', 'CON',
                       'POR', 'PARA', 'ESTO', 'ESTE', 'ESTA', 'ESE', 'ESA', 'QUE', 'QUÉ',
                       'THE', 'AN', 'OF', 'FOR', 'IN', 'IS', 'IT', 'LE', 'LES', 'DU', 'DES'];
    limpio = limpio.split(' ').filter(w => !stopWords.includes(w)).join(' ').trim();

    // 2. Extraer formato (patrón NNxNN, ej: 75x120, 20X20, 75 POR 120)
    let formato = '';
    const matchFormato = limpio.match(/(\d{1,3})\s*[Xx×]\s*(\d{1,3})/);
    if (matchFormato) {
        formato = matchFormato[1] + 'x' + matchFormato[2];
        limpio = limpio.replace(matchFormato[0], '').trim();
    } else {
        const matchPor = limpio.match(/(\d{1,3})\s+POR\s+(\d{1,3})/i);
        if (matchPor) {
            formato = matchPor[1] + 'x' + matchPor[2];
            limpio = limpio.replace(matchPor[0], '').trim();
        }
    }

    // 3. Extraer calidad (si dice "PRIMERA", "SEGUNDA", "CALIDAD A")
    let calidad = '';
    const matchCalidad = limpio.match(/\bCALIDAD\s+(\S+)/);
    if (matchCalidad) {
        calidad = matchCalidad[1];
        limpio = limpio.replace(matchCalidad[0], '').trim();
    } else if (/\bPRIMERA\b/.test(limpio)) {
        calidad = '1';
        limpio = limpio.replace(/\bPRIMERA\b/, '').trim();
    } else if (/\bSEGUNDA\b/.test(limpio)) {
        calidad = '2';
        limpio = limpio.replace(/\bSEGUNDA\b/, '').trim();
    }

    // 4. El resto es la descripción
    let descripcion = limpio.replace(/\s+/g, ' ').trim();

    // 5. Reset solo valores de selects (sin efectos secundarios de limpiarFiltros)
    ['filter-formato', 'filter-serie', 'filter-color', 'filter-existencias', 'filter-tipo-producto'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });

    // 6. Aplicar filtros extraídos de la voz
    const selFormato = document.getElementById('filter-formato');
    if (formato && selFormato) {
        const partes = formato.toLowerCase().split('x');
        const num1 = parseInt(partes[0], 10);
        const num2 = parseInt(partes[1], 10);

        const opcion = Array.from(selFormato.options).find(o => {
            if (!o.value) return false;
            const m = o.value.match(/(\d+)\s*[Xx×]\s*(\d+)/);
            if (!m) return false;
            const n1 = parseInt(m[1], 10);
            const n2 = parseInt(m[2], 10);
            return (n1 === num1 && n2 === num2) || (n1 === num2 && n2 === num1);
        });
        if (opcion) selFormato.value = opcion.value;
    }

    // Helper: match select con prioridad exact > startsWith > includes (estricto)
    function matchSelectVoz(selectId, palabras) {
        const sel = document.getElementById(selectId);
        if (!sel || !palabras.length) return;
        for (const palabra of palabras) {
            if (!palabra || palabra.length < 2) continue;
            // 1. Exact match (val o txt)
            let opcion = Array.from(sel.options).find(o => {
                if (!o.value) return false;
                return o.value.toUpperCase() === palabra || o.text.toUpperCase() === palabra;
            });
            // 2. startsWith solo si palabra >= 4 chars
            if (!opcion && palabra.length >= 4) {
                opcion = Array.from(sel.options).find(o => {
                    if (!o.value) return false;
                    return o.value.toUpperCase().startsWith(palabra) || o.text.toUpperCase().startsWith(palabra);
                });
            }
            // 3. includes solo si palabra >= 5 chars (evitar false positives como ARES→OLIVARES)
            if (!opcion && palabra.length >= 5) {
                opcion = Array.from(sel.options).find(o => {
                    if (!o.value) return false;
                    return o.value.toUpperCase().includes(palabra) || o.text.toUpperCase().includes(palabra);
                });
            }
            if (opcion && opcion.value) {
                sel.value = opcion.value;
                break; // No eliminar palabra de descripcion
            }
        }
    }

    const palabrasDesc = descripcion ? descripcion.split(' ') : [];
    matchSelectVoz('filter-serie', palabrasDesc);
    matchSelectVoz('filter-color', palabrasDesc);

    if (calidad) {
        const selCalidad = document.getElementById('filter-calidad');
        if (selCalidad) {
            const opcion = Array.from(selCalidad.options).find(o =>
                o.value.toUpperCase().includes(calidad)
            );
            if (opcion && opcion.value) selCalidad.value = opcion.value;
        }
    }

    // 7. Guardar SIEMPRE el texto limpio completo como descripción de búsqueda
    descripcion = descripcion.replace(/\s+/g, ' ').trim();
    // Filtrar palabras de 1 solo carácter que puedan haber quedado
    descripcion = descripcion.split(' ').filter(w => w.length >= 2).join(' ').trim();
    if (descripcion) {
        window._vozDescripcion = descripcion;
    }

    // 8. Ejecutar búsqueda
    setTimeout(() => buscarStocks(), 50);
}

function mostrarToastVoz(texto) {
    // Eliminar toast anterior si existe
    const prev = document.getElementById('voice-toast');
    if (prev) prev.remove();

    const toast = document.createElement('div');
    toast.id = 'voice-toast';
    toast.className = 'voice-toast';
    toast.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg> <span>"' + texto + '"</span>';
    document.body.appendChild(toast);

    // Auto-eliminar tras 4 segundos
    setTimeout(() => {
        toast.classList.add('voice-toast-hide');
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// Cargar configuración de WhatsApp
async function cargarConfigWhatsApp() {
    try {
        const empresaId = localStorage.getItem('empresa_id') || '1';
        const response = await fetch(`${API_URL}/api/consultas/whatsapp-config?empresa_id=${empresaId}`, {
            credentials: 'include'
        });
        const data = await response.json();
        whatsappConfig = {
            habilitado: data.habilitado || false,
            numero: data.numero || null
        };
        console.log(`📱 WhatsApp habilitado: ${whatsappConfig.habilitado}`);
    } catch (error) {
        console.error('Error al cargar config WhatsApp:', error);
        whatsappConfig = { habilitado: false, numero: null };
    }
}

// Verificar si está en modo espejo y mostrar indicador
async function verificarModoEspejo() {
    try {
        const empresaId = localStorage.getItem('empresa_id') || '1';
        const response = await fetch(`${API_URL}/api/parametros/modo-espejo?empresa_id=${empresaId}`, {
            credentials: 'include'
        });
        const data = await response.json();

        const indicator = document.getElementById('mirror-indicator');
        if (indicator) {
            if (data.modo_espejo) {
                indicator.style.display = 'flex';
                const dateSpan = document.getElementById('mirror-date');
                if (dateSpan && data.fecha_sincronizacion) {
                    // Formatear fecha
                    const fecha = new Date(data.fecha_sincronizacion);
                    dateSpan.textContent = fecha.toLocaleString('es-ES', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit'
                    });
                }
                console.log(`🔄 Modo espejo activo - Última sincronización: ${data.fecha_sincronizacion}`);
            } else {
                indicator.style.display = 'none';
            }
        }
    } catch (error) {
        console.error('Error al verificar modo espejo:', error);
    }
}

// Aplicar estado de propuestas a los elementos de la UI
function aplicarEstadoPropuestas() {
    // Botón flotante del carrito
    const carritoBtn = document.querySelector('.carrito-btn');
    if (carritoBtn) {
        carritoBtn.style.display = propuestasHabilitadas ? 'flex' : 'none';
    }

    // Opciones del menú relacionadas con propuestas
    const menuItems = document.querySelectorAll('.menu-item');
    menuItems.forEach(item => {
        const text = item.textContent.toLowerCase();
        if (text.includes('propuesta') || text.includes('proposal')) {
            item.style.display = propuestasHabilitadas ? 'flex' : 'none';
        }
    });

    // Si hay datos cargados, re-renderizar la tabla
    if (stocksData && stocksData.length > 0) {
        mostrarTabla(stocksData);
    }
}

// ==================== GRID CON IMÁGENES ====================

// Verificar si se deben mostrar imágenes en la tabla/tarjetas
async function verificarGridConImagenes() {
    try {
        const empresaId = localStorage.getItem('empresa_id') || '1';
        const response = await fetch(`${API_URL}/api/parametros/grid-con-imagenes?empresa_id=${empresaId}`);
        const data = await response.json();
        gridConImagenes = data.habilitado;
        console.log(`🖼️ Grid con imágenes: ${gridConImagenes}`);

        // Si hay datos cargados, re-renderizar la tabla con/sin imágenes
        if (stocksData && stocksData.length > 0) {
            mostrarTabla(stocksData);
        }

        return gridConImagenes;
    } catch (error) {
        console.error('Error al verificar grid con imágenes:', error);
        // Por defecto, desactivar imágenes si hay error
        gridConImagenes = false;
        return false;
    }
}

// ==================== PRECIOS ====================

// Verificar si se deben mostrar precios en la tabla/tarjetas
async function verificarMostrarPrecios() {
    try {
        const params = new URLSearchParams();
        addEmpresaToParams(params);

        const response = await fetch(`${API_URL}/api/parametros/mostrar-precios?${params}`, {
            credentials: 'include'
        });
        if (!response.ok) {
            console.warn(`💰 Mostrar precios: endpoint respondió ${response.status}`);
            mostrarPrecios = false;
            return false;
        }
        const data = await response.json();
        mostrarPrecios = data.habilitado;
        console.log(`💰 Mostrar precios: ${mostrarPrecios}`);
        return mostrarPrecios;
    } catch (error) {
        console.error('Error al verificar mostrar precios:', error);
        mostrarPrecios = false;
        return false;
    }
}

// ==================== COLUMNAS OPCIONALES ====================

// Verificar qué columnas opcionales debe mostrar esta empresa
async function verificarColumnasOpcionales() {
    try {
        const params = new URLSearchParams();
        addEmpresaToParams(params);

        const response = await fetch(`${API_URL}/api/parametros/columnas-opcionales?${params}`, {
            credentials: 'include'
        });
        if (!response.ok) {
            console.warn(`📋 Columnas opcionales: endpoint respondió ${response.status}`);
            return;
        }
        const data = await response.json();
        columnasOpcionales = data.columnas || ['color'];
        console.log(`📋 Columnas opcionales: [${columnasOpcionales.join(', ')}]`);
    } catch (error) {
        console.error('Error al verificar columnas opcionales:', error);
    }
}

// Comprobar si una columna es visible según la configuración
function esColumnaVisible(col) {
    const fijas = ['codigo', 'descripcion', 'tono', 'calibre', 'existencias'];
    if (fijas.includes(col)) return true;
    if (col === 'precio') return mostrarPrecios;
    // 'serie' en el grid corresponde a 'modelo' en los parámetros
    if (col === 'serie') return columnasOpcionales.includes('modelo');
    return columnasOpcionales.includes(col);
}

// Ocultar/mostrar filtros del sidebar según columnas opcionales
function aplicarVisibilidadFiltros() {
    document.querySelectorAll('[data-optional-column]').forEach(el => {
        el.style.display = esColumnaVisible(el.dataset.optionalColumn) ? '' : 'none';
    });
}

// Formatear precio en formato EUR (1.234,56 €)
function formatearPrecio(precio) {
    if (precio == null || precio === undefined) return '-';
    return parseFloat(precio).toLocaleString('es-ES', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }) + ' \u20AC';
}

// ==================== PAGINACIÓN (FRONTEND CUANDO HABILITADO) ====================

// Cargar configuración de paginación desde parámetros del sistema
// Si está habilitado, usa paginación frontend (cargar todos, paginar en JS)
// Si está deshabilitado, muestra todos los datos sin paginar
async function cargarConfigPaginacion() {
    try {
        const params = new URLSearchParams();
        addEmpresaToParams(params);

        const response = await fetch(`${API_URL}/api/parametros/paginacion-config?${params}`, {
            credentials: 'include'
        });

        if (response.ok) {
            const config = await response.json();
            paginacionBackend.habilitado = config.habilitado || false;
            paginacionBackend.limite = config.limite || 50;

            if (paginacionBackend.habilitado) {
                itemsPorPagina = paginacionBackend.limite;
                console.log(`📄 Paginación frontend habilitada: ${itemsPorPagina} items/página`);
            } else {
                console.log('📄 Paginación deshabilitada: mostrando todos los datos');
            }
        } else {
            paginacionBackend.habilitado = false;
            console.log('📄 Paginación deshabilitada (sin configuración)');
        }
    } catch (error) {
        console.log('Error cargando config paginación:', error);
        paginacionBackend.habilitado = false;
    }
    return paginacionBackend;
}

// ==================== CARGA DE THUMBNAILS ====================

// Cola de códigos pendientes de cargar
let thumbnailQueue = [];
let thumbnailTimeout = null;

// Cargar thumbnails en batch (más eficiente que peticiones individuales)
async function cargarThumbnailsBatch(codigos) {
    if (codigos.length === 0) return;

    try {
        const response = await fetchWithCsrf(`${API_URL}/api/stocks/thumbnails`, {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ codigos: codigos, quality: gridConImagenes ? 'grid' : 'thumb' })
        });

        if (response.ok) {
            const thumbnails = await response.json();
            // Aplicar thumbnails a las imágenes correspondientes
            // Buscar por cada imagen porque los códigos pueden tener espacios
            document.querySelectorAll('.stock-thumb[data-codigo]').forEach(imgElement => {
                const codigoImg = imgElement.dataset.codigo.trim();
                const imagen = thumbnails[codigoImg];
                if (imagen && !imgElement.classList.contains('loaded')) {
                    imgElement.src = `data:image/jpeg;base64,${imagen}`;
                    imgElement.classList.add('loaded');
                }
            });
        }
    } catch (error) {
        console.log('Error al cargar thumbnails en batch:', error);
    }
}

// Procesar cola de thumbnails pendientes
function procesarColaThumbnails() {
    if (thumbnailQueue.length === 0) return;

    // Tomar hasta 50 códigos de la cola (límite del endpoint)
    const codigos = thumbnailQueue.splice(0, 50);
    cargarThumbnailsBatch(codigos);
}

// Añadir código a la cola y programar carga
function encolarThumbnail(codigo) {
    const codigoTrim = codigo.trim();
    if (!thumbnailQueue.includes(codigoTrim)) {
        thumbnailQueue.push(codigoTrim);
    }

    // Cancelar timeout anterior y programar uno nuevo
    // Esto agrupa múltiples imágenes que entran en viewport casi simultáneamente
    if (thumbnailTimeout) {
        clearTimeout(thumbnailTimeout);
    }
    thumbnailTimeout = setTimeout(procesarColaThumbnails, 50);
}

// Inicializar Intersection Observer para lazy loading de imágenes
function initImageObserver() {
    if (!gridConImagenes) return;

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                const img = entry.target;
                const codigo = img.dataset.codigo;
                if (codigo && !img.classList.contains('loaded')) {
                    encolarThumbnail(codigo);
                }
                observer.unobserve(img);
            }
        });
    }, {
        rootMargin: '100px',
        threshold: 0.1
    });

    // Observar todas las imágenes de thumbnail
    document.querySelectorAll('.stock-thumb[data-codigo]').forEach(img => {
        observer.observe(img);
    });
}

// ==================== AUTENTICACIÓN ====================

// Verificar autenticación
async function checkAuth() {
    try {
        console.log('🔐 Verificando autenticación...');
        const response = await fetch(`${API_URL}/api/current-user`, {
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        console.log('Auth response status:', response.status);

        if (!response.ok) {
            console.log('❌ No autenticado, redirigiendo a login...');
            window.location.href = '/login';
            return false;
        }

        const user = await response.json();
        console.log('✅ Usuario autenticado:', user.username);

        // Si debe cambiar contraseña, redirigir al login
        if (user.debe_cambiar_password) {
            console.log('⚠️ Usuario debe cambiar contraseña, redirigiendo a login...');
            window.location.replace('/login');
            return false;
        }

        await displayUserInfo(user);
        return true;
    } catch (error) {
        console.error('❌ Error verificando autenticación:', error);
        window.location.href = '/login';
        return false;
    }
}

// Mostrar información del usuario en el menú
async function displayUserInfo(user) {
    currentUser = user;

    // Actualizar nombre en el botón del menú
    const userNameDisplay = document.getElementById('user-name-display');
    if (userNameDisplay) {
        userNameDisplay.textContent = user.full_name || user.username;
    }

    // Actualizar nombre y rol en el header del menú
    const menuUserName = document.getElementById('menu-user-name');
    const menuUserRol = document.getElementById('menu-user-rol');
    if (menuUserName) {
        menuUserName.textContent = user.full_name || user.username;
    }
    if (menuUserRol) {
        const rolTexts = {
            'usuario': t('roles.user') || 'Usuario',
            'administrador': t('roles.admin') || 'Administrador',
            'superusuario': t('roles.superuser') || 'Superusuario'
        };
        menuUserRol.textContent = rolTexts[user.rol] || user.rol;
    }

    // Mostrar sección de admin si el usuario es administrador o superusuario
    const adminSection = document.getElementById('menu-admin-section');
    if (adminSection) {
        if (user.rol === 'administrador' || user.rol === 'superusuario') {
            adminSection.style.display = 'block';
        } else {
            adminSection.style.display = 'none';
        }
    }

    // Mostrar secciones del sidebar si es admin
    const sidebarAdminSection = document.getElementById('sidebar-admin-section');
    const sidebarConfigSection = document.getElementById('sidebar-config-section');
    if (sidebarAdminSection) {
        sidebarAdminSection.style.display = (user.rol === 'administrador' || user.rol === 'superusuario') ? 'block' : 'none';
    }
    if (sidebarConfigSection) {
        sidebarConfigSection.style.display = (user.rol === 'administrador' || user.rol === 'superusuario') ? 'block' : 'none';
    }

    // Mostrar "Mis Clientes" si tiene administrador_clientes
    if (user.administrador_clientes) {
        const misClientes = document.getElementById('sidebar-mis-clientes');
        if (misClientes) misClientes.style.display = '';
    }

    // Ocultar Parámetros y Control BD si no es superusuario
    if (user.rol !== 'superusuario') {
        const sidebarParametros = document.getElementById('sidebar-parametros');
        const sidebarControlBd = document.getElementById('sidebar-control-bd');
        if (sidebarParametros) sidebarParametros.style.display = 'none';
        if (sidebarControlBd) sidebarControlBd.style.display = 'none';
    }

    // Mostrar Mis Pedidos / Pedidos solo si está habilitado (ocultos por defecto en CSS)
    try {
        const respPedidos = await fetch(`${API_URL}/api/parametros/visible-pedidos`, { credentials: 'include' });
        if (respPedidos.ok) {
            const dPedidos = await respPedidos.json();
            if (dPedidos.habilitado) {
                const elMisPedidos = document.getElementById('sidebar-mis-pedidos');
                const elTodosPedidos = document.getElementById('sidebar-todos-pedidos');
                if (elMisPedidos) elMisPedidos.style.display = 'flex';
                if (elTodosPedidos) elTodosPedidos.style.display = 'flex';
            }
        }
    } catch (e) {}

    // Mostrar Mis Albaranes / Albaranes solo si está habilitado (ocultos por defecto en CSS)
    try {
        const respAlb = await fetch(`${API_URL}/api/parametros/visible-albaranes`, { credentials: 'include' });
        if (respAlb.ok) {
            const dAlb = await respAlb.json();
            if (dAlb.habilitado) {
                const elMisAlb = document.getElementById('sidebar-mis-albaranes');
                const elTodosAlb = document.getElementById('sidebar-todos-albaranes');
                if (elMisAlb) elMisAlb.style.display = 'flex';
                if (elTodosAlb) elTodosAlb.style.display = 'flex';
            }
        }
    } catch (e) {}

    // Mostrar Mis Facturas / Facturas solo si está habilitado (ocultos por defecto en CSS)
    try {
        const respFac = await fetch(`${API_URL}/api/parametros/visible-facturas`, { credentials: 'include' });
        if (respFac.ok) {
            const dFac = await respFac.json();
            if (dFac.habilitado) {
                const elMisFac = document.getElementById('sidebar-mis-facturas');
                const elTodasFac = document.getElementById('sidebar-todas-facturas');
                if (elMisFac) elMisFac.style.display = 'flex';
                if (elTodasFac) elTodasFac.style.display = 'flex';
            }
        }
    } catch (e) {}

    // Mostrar Mis Propuestas / Propuestas solo si está habilitado (ocultos por defecto)
    try {
        const respPro = await fetch(`${API_URL}/api/parametros/visible-propuestas`, { credentials: 'include' });
        if (respPro.ok) {
            const dPro = await respPro.json();
            if (dPro.habilitado) {
                const elMisPro = document.getElementById('sidebar-mis-propuestas');
                const elTodasPro = document.getElementById('sidebar-todas-propuestas');
                if (elMisPro) elMisPro.style.display = 'flex';
                if (elTodasPro) elTodasPro.style.display = 'flex';
            }
        }
    } catch (e) {}

    // Mostrar Stocks Anulados solo si está habilitado (oculto por defecto)
    try {
        const respAnu = await fetch(`${API_URL}/api/parametros/visible-stock-anulados`, { credentials: 'include' });
        if (respAnu.ok) {
            const dAnu = await respAnu.json();
            if (dAnu.habilitado) {
                const elStocksAnu = document.getElementById('sidebar-stocks-anulados');
                if (elStocksAnu) elStocksAnu.style.display = 'flex';
            }
        }
    } catch (e) {}

    // Mostrar Búsqueda Mágica solo si está habilitado (oculto por defecto)
    try {
        const respBM = await fetch(`${API_URL}/api/parametros/visible-busqueda-magica`, { credentials: 'include' });
        if (respBM.ok) {
            const dBM = await respBM.json();
            if (dBM.habilitado) {
                const elBM = document.getElementById('sidebar-busqueda-magica');
                if (elBM) elBM.style.display = 'flex';
            }
        }
    } catch (e) {}

    // Consultas y Favoritos: visibles por defecto, se ocultan solo si el
    // parámetro lo dice. La respuesta se cachea para que theme-init.js los
    // oculte ya en <head> y no se vean aparecer y desaparecer.
    await cacheMenuVisibility('visible-consultas', 'visibleConsultas');
    await cacheMenuVisibility('visible-favoritos', 'visibleFavoritos');

    // Mostrar opción de contexto solo para superusuarios
    const menuItemContext = document.getElementById('menu-item-context');
    const menuDividerContext = document.getElementById('menu-divider-context');
    if (menuItemContext && menuDividerContext) {
        if (user.rol === 'superusuario') {
            menuItemContext.style.display = 'flex';
            menuDividerContext.style.display = 'block';
        } else {
            menuItemContext.style.display = 'none';
            menuDividerContext.style.display = 'none';
        }
    }

    // Cargar logo en el header
    const headerLogo = document.getElementById('header-logo');
    if (headerLogo) {
        const logoUrl = localStorage.getItem('logoUrl');
        if (logoUrl) {
            headerLogo.src = logoUrl;
        }
    }

    console.log(`👤 Usuario: ${user.username}, Rol: ${user.rol}`);
}

// Toggle del menú de usuario
function toggleUserMenu() {
    const menuBtn = document.getElementById('menu-btn');
    const menuDropdown = document.getElementById('menu-dropdown');

    if (menuDropdown.classList.contains('show')) {
        menuDropdown.classList.remove('show');
        menuBtn.classList.remove('active');
    } else {
        menuDropdown.classList.add('show');
        menuBtn.classList.add('active');
    }
}

// Cerrar menú al hacer clic fuera
document.addEventListener('click', function (event) {
    const menuContainer = document.querySelector('.menu-container');
    const menuDropdown = document.getElementById('menu-dropdown');
    const menuBtn = document.getElementById('menu-btn');

    if (menuContainer && !menuContainer.contains(event.target)) {
        if (menuDropdown) menuDropdown.classList.remove('show');
        if (menuBtn) menuBtn.classList.remove('active');
    }
});

// Navegar a diferentes secciones
// NO se pasa empresa en la URL - el backend obtiene empresa_id de la sesión
function navigateTo(section) {
    // Cerrar el menú
    const menuDropdown = document.getElementById('menu-dropdown');
    const menuBtn = document.getElementById('menu-btn');
    if (menuDropdown) menuDropdown.classList.remove('show');
    if (menuBtn) menuBtn.classList.remove('active');

    // Navegar según la sección (sin parámetros - el backend usa la sesión)
    switch (section) {
        case 'mis-propuestas':
            window.location.href = 'mis-propuestas.html';
            break;
        case 'todas-propuestas':
            window.location.href = 'todas-propuestas.html';
            break;
        case 'todas-consultas':
            window.location.href = 'todas-consultas.html';
            break;
        case 'usuarios':
            window.location.href = 'usuarios.html';
            break;
        case 'email-config':
            window.location.href = 'email-config.html';
            break;
        case 'parametros':
            window.location.href = 'parametros.html';
            break;
        case 'dashboard':
            window.location.href = 'dashboard.html';
            break;
        case 'empresa-logo':
            window.location.href = 'empresa-logo.html';
            break;
        default:
            console.log('Sección no reconocida:', section);
    }
}

// Mostrar información de contexto (debug)
async function showContextInfo() {
    try {
        const response = await fetch(`${API_URL}/api/context-info`, {
            credentials: 'include'
        });

        if (!response.ok) {
            throw new Error('No se pudo obtener la información de contexto');
        }

        const info = await response.json();

        const modal = document.createElement('div');
        modal.className = 'context-modal-overlay';
        modal.innerHTML = `
            <div class="context-modal">
                <div class="context-modal-header">
                    <h3>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="12" cy="12" r="10"></circle>
                            <line x1="12" y1="16" x2="12" y2="12"></line>
                            <line x1="12" y1="8" x2="12.01" y2="8"></line>
                        </svg>
                        Info de Contexto
                    </h3>
                    <button class="context-modal-close" onclick="this.closest('.context-modal-overlay').remove()">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>
                <div class="context-modal-body">
                    <!-- Usuario -->
                    <div class="context-section">
                        <div class="context-section-header">
                            <div class="context-section-icon user">👤</div>
                            <span class="context-section-title">Usuario</span>
                        </div>
                        <div class="context-card">
                            <div class="context-row">
                                <span class="context-label">ID</span>
                                <span class="context-value">${info.user.id}</span>
                            </div>
                            <div class="context-row">
                                <span class="context-label">Username</span>
                                <span class="context-value">${info.user.username}</span>
                            </div>
                            <div class="context-row">
                                <span class="context-label">Nombre</span>
                                <span class="context-value">${info.user.full_name || 'N/A'}</span>
                            </div>
                            <div class="context-row">
                                <span class="context-label">Rol</span>
                                <span class="context-value">${info.user.rol}</span>
                            </div>
                            <div class="context-row">
                                <span class="context-label">Cliente ID</span>
                                <span class="context-value ${info.user.cliente_id ? '' : 'na'}">${info.user.cliente_id || 'N/A'}</span>
                            </div>
                        </div>
                    </div>

                    <!-- Sesión -->
                    <div class="context-section">
                        <div class="context-section-header">
                            <div class="context-section-icon session">🔗</div>
                            <span class="context-section-title">Sesión</span>
                        </div>
                        <div class="context-card">
                            <div class="context-row">
                                <span class="context-label">Connection</span>
                                <span class="context-value">${info.session.connection}</span>
                            </div>
                            <div class="context-row">
                                <span class="context-label">Empresa ID</span>
                                <span class="context-value">${info.session.empresa_id}</span>
                            </div>
                            <div class="context-row">
                                <span class="context-label">Empresa</span>
                                <span class="context-value">${info.session.empresa_nombre || 'N/A'}</span>
                            </div>
                            <div class="context-row">
                                <span class="context-label">User ID</span>
                                <span class="context-value">${info.session.user_id}</span>
                            </div>
                        </div>
                    </div>

                    <!-- DB Config -->
                    <div class="context-section">
                        <div class="context-section-header">
                            <div class="context-section-icon database">🗄️</div>
                            <span class="context-section-title">DB Config</span>
                        </div>
                        <div class="context-card">
                            <div class="context-row">
                                <span class="context-label">Estado</span>
                                <span class="context-status-badge ${info.has_db_config ? 'cached' : 'not-cached'}">
                                    ${info.has_db_config ? '✓ Cacheado' : '✗ Sin cache'}
                                </span>
                            </div>
                            ${info.has_db_config ? `
                                <div class="context-row">
                                    <span class="context-label">Server</span>
                                    <span class="context-value">${info.db_config.dbserver}</span>
                                </div>
                                <div class="context-row">
                                    <span class="context-label">Port</span>
                                    <span class="context-value">${info.db_config.dbport || '1433'}</span>
                                </div>
                                <div class="context-row">
                                    <span class="context-label">Database</span>
                                    <span class="context-value">${info.db_config.dbname}</span>
                                </div>
                                <div class="context-row">
                                    <span class="context-label">Login</span>
                                    <span class="context-value">${info.db_config.dblogin}</span>
                                </div>
                            ` : `
                                <div class="context-row">
                                    <span class="context-label">Info</span>
                                    <span class="context-value error">Buscará en BD Central</span>
                                </div>
                            `}
                        </div>
                    </div>

                    <!-- LocalStorage -->
                    <div class="context-section">
                        <div class="context-section-header">
                            <div class="context-section-icon storage">💾</div>
                            <span class="context-section-title">LocalStorage</span>
                        </div>
                        <div class="context-card">
                            <div class="context-row">
                                <span class="context-label">connection</span>
                                <span class="context-value ${localStorage.getItem('connection') ? '' : 'na'}">${localStorage.getItem('connection') || 'N/A'}</span>
                            </div>
                            <div class="context-row">
                                <span class="context-label">empresa_id</span>
                                <span class="context-value ${localStorage.getItem('empresa_id') ? '' : 'na'}">${localStorage.getItem('empresa_id') || 'N/A'}</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
        document.body.appendChild(modal);

    } catch (error) {
        console.error('Error al obtener info de contexto:', error);
        UIFeedback.toast('Error: ' + error.message, 'error');
    }
}

// Cerrar sesión
async function logout() {
    if (await UIFeedback.confirm({ message: t('auth.logoutConfirm') })) {
        try {
            await fetchWithCsrf(`${API_URL}/api/logout`, {
                method: 'POST',
                credentials: 'include'
            });
            window.location.href = '/login';
        } catch (error) {
            console.error('Error al cerrar sesión:', error);
            UIFeedback.toast(t('auth.logoutError'), 'error');
        }
    }
}

// ==================== CAMBIO DE CONTRASENA ====================

function showChangePasswordModal() {
    document.getElementById('change-password-modal').style.display = 'flex';
    document.getElementById('current-password').value = '';
    document.getElementById('new-password').value = '';
    document.getElementById('confirm-password').value = '';
    document.getElementById('change-password-error').style.display = 'none';
    document.getElementById('change-password-success').style.display = 'none';
    document.getElementById('change-password-btn').disabled = false;
    document.getElementById('change-password-btn').textContent = t('changePassword.changeButton');
}

function hideChangePasswordModal() {
    document.getElementById('change-password-modal').style.display = 'none';
}

async function handleVoluntaryPasswordChange() {
    const currentPwd = document.getElementById('current-password').value;
    const newPwd = document.getElementById('new-password').value;
    const confirmPwd = document.getElementById('confirm-password').value;
    const errorEl = document.getElementById('change-password-error');
    const successEl = document.getElementById('change-password-success');
    const btn = document.getElementById('change-password-btn');

    errorEl.style.display = 'none';
    successEl.style.display = 'none';

    if (!currentPwd) {
        errorEl.textContent = t('changePassword.currentPasswordRequired');
        errorEl.style.display = 'block';
        return;
    }
    if (newPwd.length < 6) {
        errorEl.textContent = t('changePassword.minLength');
        errorEl.style.display = 'block';
        return;
    }
    if (newPwd !== confirmPwd) {
        errorEl.textContent = t('changePassword.mismatch');
        errorEl.style.display = 'block';
        return;
    }

    btn.disabled = true;
    btn.textContent = t('changePassword.changing');

    try {
        const response = await fetchWithCsrf(`${API_URL}/api/usuarios/cambiar-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ current_password: currentPwd, new_password: newPwd })
        });
        const data = await response.json();
        if (response.ok && data.success) {
            successEl.textContent = t('changePassword.success');
            successEl.style.display = 'block';
            setTimeout(() => hideChangePasswordModal(), 2000);
        } else {
            errorEl.textContent = data.error || t('changePassword.error');
            errorEl.style.display = 'block';
            btn.disabled = false;
            btn.textContent = t('changePassword.changeButton');
        }
    } catch (error) {
        errorEl.textContent = t('changePassword.error');
        errorEl.style.display = 'block';
        btn.disabled = false;
        btn.textContent = t('changePassword.changeButton');
    }
}

// ==================== FUNCIONES DE STOCKS ====================

// Cargar opciones de los filtros desplegables (usando endpoint valores-unicos)
async function cargarOpcionesFiltros() {
    try {
        console.log('📊 Cargando opciones de filtros (valores únicos)...');
        const params = new URLSearchParams();
        addEmpresaToParams(params);
        params.append('limite', '500');

        // Definir filtros sidebar y sus columnas asociadas
        const filtrosSidebar = [
            { columna: 'formato', selectId: 'filter-formato', siempreVisible: true },
            { columna: 'tipo_producto', selectId: 'filter-tipo-producto', siempreVisible: false },
            { columna: 'serie', selectId: 'filter-serie', siempreVisible: true },
            { columna: 'color', selectId: 'filter-color', siempreVisible: false },
            { columna: 'calidad', selectId: 'filter-calidad', siempreVisible: true }
        ];

        // Solo cargar valores para filtros visibles
        const filtrosACargar = filtrosSidebar.filter(f => f.siempreVisible || esColumnaVisible(f.columna));
        const fetchPromises = filtrosACargar.map(f =>
            fetch(`${API_URL}/api/stocks/valores-unicos/${f.columna}?${params}`, { credentials: 'include' })
        );

        const responses = await Promise.all(fetchPromises);
        for (const res of responses) {
            if (!res.ok) throw new Error('Error al cargar valores únicos');
        }

        const dataResults = await Promise.all(responses.map(r => r.json()));

        // Llenar cada select con sus valores
        filtrosACargar.forEach((filtro, i) => {
            const valores = dataResults[i].valores || [];
            const select = document.getElementById(filtro.selectId);
            if (select) {
                valores.forEach(val => {
                    const option = document.createElement('option');
                    option.value = val;
                    option.textContent = val;
                    select.appendChild(option);
                });
                console.log(`${filtro.columna} únicos:`, valores.length);
            }
        });

        // Ocultar/mostrar filtros del sidebar según columnas opcionales
        aplicarVisibilidadFiltros();

        // Mostrar panel de filtros (estaba oculto para evitar flash)
        const filtersPanel = document.querySelector('.filters');
        if (filtersPanel) filtersPanel.style.visibility = '';

        console.log('✅ Filtros cargados correctamente (sin cargar datos del grid)');
    } catch (error) {
        console.error('❌ Error al cargar opciones de filtros:', error);
        // Mostrar filtros aunque haya error (para que no queden ocultos)
        const filtersPanel = document.querySelector('.filters');
        if (filtersPanel) filtersPanel.style.visibility = '';
        if (error.message && error.message.includes('401')) {
            window.location.href = '/login';
        }
    }
}

// Mostrar estado inicial del grid (esperando búsqueda)
// Mostrar carga minimalista en el grid (sin modal)
function mostrarCargandoInline() {
    const container = document.getElementById('table-container');
    if (container) {
        container.innerHTML = `
            <div class="inline-loading">
                <div class="inline-loading-spinner"></div>
                <p>${(() => { const txt = t('common.loading'); return txt && !txt.includes('.') ? txt : 'Cargando...'; })()}</p>
            </div>
        `;
    }
    // Ocultar paginación
    const paginationEl = document.querySelector('.stock-grid-pagination');
    if (paginationEl) paginationEl.style.display = 'none';
    // Footer
    const footerEl = document.getElementById('stock-grid-footer');
    if (footerEl) footerEl.textContent = '';
}

function mostrarEstadoInicial() {
    mostrarCargando(false);
    const container = document.getElementById('table-container');
    if (container) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">🔍</div>
                <h3>${t('filters.searchTitle') || 'Buscar productos'}</h3>
                <p>${t('filters.searchMessage') || 'Usa los filtros y presiona "Buscar" o "Ver todos" para mostrar los datos.'}</p>
            </div>
        `;
    }
    // Ocultar paginación
    const paginationEl = document.querySelector('.stock-grid-pagination');
    if (paginationEl) paginationEl.style.display = 'none';
    // Footer
    const footerEl = document.getElementById('stock-grid-footer');
    if (footerEl) footerEl.textContent = t('filters.waitingSearch') || 'Esperando búsqueda...';
}

// Cargar todos los stocks (siempre carga todo, paginación en frontend)
async function cargarTodos() {
    try {
        mostrarCargandoInline();
        console.log('📦 Cargando todos los stocks...');

        // Limpiar filtros del panel lateral
        ['filter-formato', 'filter-serie', 'filter-calidad', 'filter-color', 'filter-existencias', 'filter-tipo-producto'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });

        // Limpiar filtros de columna del grid
        filtrosColumna = [];
        filtrosActivos = [];
        renderizarChipsFiltrosColumna();
        actualizarIconosFiltro();

        const params = new URLSearchParams();
        addEmpresaToParams(params);

        const response = await fetch(`${API_URL}/api/stocks?${params}`, {
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        console.log('Stocks response status:', response.status);

        if (response.status === 401) {
            console.log('❌ 401 - Redirigiendo a login...');
            window.location.href = '/login';
            return;
        }

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        allStocksData = data;
        totalItems = allStocksData.length;
        console.log('✅ Stocks cargados:', totalItems, 'registros');

        paginaActual = 1;
        mostrarDatos();
        mostrarCargando(false);

        // Cargar favoritos del usuario para los items visibles
        if (allStocksData.length > 0) cargarFavoritos(allStocksData);
    } catch (error) {
        console.error('❌ Error al cargar stocks:', error);
        mostrarCargando(false);
        mostrarError(t('errors.loadingStocks'));
    }
}

// Mostrar datos con paginación frontend (si está habilitada)
function mostrarDatos() {
    if (paginacionBackend.habilitado) {
        // Paginación habilitada: mostrar solo página actual
        const inicio = (paginaActual - 1) * itemsPorPagina;
        const fin = inicio + itemsPorPagina;
        stocksData = allStocksData.slice(inicio, fin);
        mostrarTabla(stocksData);
        mostrarPaginacion();
    } else {
        // Paginación deshabilitada: mostrar todos los datos
        stocksData = allStocksData;
        mostrarTabla(stocksData);
        ocultarPaginacion();
    }
}

// Cambiar de página (solo si paginación habilitada)
async function irAPagina(pagina) {
    if (!paginacionBackend.habilitado) return;

    const totalPaginas = Math.ceil(totalItems / itemsPorPagina);
    if (pagina < 1 || pagina > totalPaginas) return;
    paginaActual = pagina;
    mostrarDatos();
    // Scroll al inicio del contenido
    document.getElementById('table-container').scrollIntoView({ behavior: 'smooth' });
}

// Mostrar controles de paginación (siempre frontend)
function mostrarPaginacion() {
    const registrosPorPagina = itemsPorPagina;
    const totalPaginas = Math.ceil(totalItems / itemsPorPagina);

    // Si solo hay 1 página, mostrar footer sin botones de paginación
    if (totalPaginas <= 1) {
        ocultarPaginacion();
        return;
    }


    // Ocultar el contenedor de paginación antiguo si existe
    const oldContainer = document.getElementById('pagination-container');
    if (oldContainer) oldContainer.style.display = 'none';

    // Usar el footer integrado de la tabla
    const footer = document.getElementById('stock-grid-footer');
    if (!footer) return;

    // Generar botones de página
    let paginasHTML = '';
    const maxBotones = 5;
    let inicio = Math.max(1, paginaActual - Math.floor(maxBotones / 2));
    let fin = Math.min(totalPaginas, inicio + maxBotones - 1);

    if (fin - inicio < maxBotones - 1) {
        inicio = Math.max(1, fin - maxBotones + 1);
    }

    for (let i = inicio; i <= fin; i++) {
        paginasHTML += `<button class="pagination-btn ${i === paginaActual ? 'active' : ''}"
                                onclick="irAPagina(${i})">${i}</button>`;
    }

    const registroInicio = ((paginaActual - 1) * registrosPorPagina) + 1;
    const registroFin = Math.min(paginaActual * registrosPorPagina, totalItems);

    footer.innerHTML = `
        <div class="pagination-info">
            ${t('common.showing') || 'Mostrando'} ${registroInicio}-${registroFin}
            ${t('common.of') || 'de'} ${totalItems} ${t('dataGrid.records') || 'registros'}
        </div>
        <div class="pagination-buttons">
            <button class="pagination-btn" onclick="irAPagina(1)" ${paginaActual === 1 ? 'disabled' : ''}>««</button>
            <button class="pagination-btn" onclick="irAPagina(${paginaActual - 1})" ${paginaActual === 1 ? 'disabled' : ''}>«</button>
            ${paginasHTML}
            <button class="pagination-btn" onclick="irAPagina(${paginaActual + 1})" ${paginaActual === totalPaginas ? 'disabled' : ''}>»</button>
            <button class="pagination-btn" onclick="irAPagina(${totalPaginas})" ${paginaActual === totalPaginas ? 'disabled' : ''}>»»</button>
        </div>
    `;
}

// Ocultar paginación pero mostrar total de registros
function ocultarPaginacion() {
    // Ocultar el contenedor de paginación antiguo si existe
    const oldContainer = document.getElementById('pagination-container');
    if (oldContainer) oldContainer.style.display = 'none';

    // Actualizar el footer integrado de la tabla
    const footer = document.getElementById('stock-grid-footer');
    if (footer) {
        footer.innerHTML = `${totalItems} ${t('dataGrid.records') || 'registros'}`;
    }
}

// ==================== ORDENACIÓN POR COLUMNAS ====================

// Cambiar ordenación al hacer clic en cabecera (siempre frontend)
function ordenarPorColumna(columna) {
    // Si es la misma columna, cambiar dirección; si es otra, ordenar ASC
    if (ordenActual.columna === columna) {
        ordenActual.direccion = ordenActual.direccion === 'ASC' ? 'DESC' : 'ASC';
    } else {
        ordenActual.columna = columna;
        ordenActual.direccion = 'ASC';
    }

    console.log(`📊 Ordenando por ${ordenActual.columna} ${ordenActual.direccion}`);

    // Ordenación en frontend: ordenar array local
    allStocksData.sort((a, b) => {
        let valA = a[ordenActual.columna] || '';
        let valB = b[ordenActual.columna] || '';

        // Para existencias, ordenar numéricamente
        if (ordenActual.columna === 'existencias') {
            valA = parseFloat(valA) || 0;
            valB = parseFloat(valB) || 0;
        } else {
            valA = valA.toString().toLowerCase();
            valB = valB.toString().toLowerCase();
        }

        if (ordenActual.direccion === 'ASC') {
            return valA > valB ? 1 : valA < valB ? -1 : 0;
        } else {
            return valA < valB ? 1 : valA > valB ? -1 : 0;
        }
    });
    paginaActual = 1;
    mostrarDatos();
}

// ==================== FILTROS ESTILO WORKWITHPLUS ====================

// Obtener operadores según tipo de columna
function getOperadoresPorTipo(columna) {
    const col = columnasFiltrables.find(c => c.key === columna);
    return col?.tipo === 'numero' ? operadoresNumero : operadoresTexto;
}

// Obtener label del operador
function getLabelOperador(operadorKey) {
    const op = [...operadoresTexto, ...operadoresNumero].find(o => o.key === operadorKey);
    return op?.label || operadorKey;
}

// Verificar si una columna tiene filtro activo
function tieneFiltroColumna(columna) {
    return filtrosColumna.some(f => f.columna === columna);
}

// Icono SVG de filtro para usar en popups
const iconoFiltroSVG = `<svg viewBox="0 0 16 16" fill="currentColor" width="16" height="16"><path d="M1.5 1.5A.5.5 0 0 1 2 1h12a.5.5 0 0 1 .5.5v2a.5.5 0 0 1-.128.334L10 8.692V13.5a.5.5 0 0 1-.342.474l-3 1A.5.5 0 0 1 6 14.5V8.692L1.628 3.834A.5.5 0 0 1 1.5 3.5v-2z"/></svg>`;

// Obtener valores únicos de una columna desde el backend (estilo filtro Excel)
async function getValoresUnicos(columna) {
    try {
        const response = await fetch(`${API_URL}/api/stocks/valores-unicos/${columna}?limite=100`, {
            credentials: 'include'
        });
        if (response.ok) {
            const data = await response.json();
            return data.valores || [];
        }
    } catch (error) {
        console.error('Error obteniendo valores únicos:', error);
    }
    // Fallback: usar datos locales si falla el backend
    const valores = allStocksData
        .map(item => item[columna])
        .filter(v => v !== null && v !== undefined && v !== '');
    const unicos = [...new Set(valores)].sort((a, b) =>
        String(a).localeCompare(String(b), 'es', { numeric: true })
    );
    return unicos.slice(0, 100);
}

// Filtrar lista de valores en el popup
function filtrarValoresPopup(columna) {
    const busqueda = document.getElementById(`filter-search-${columna}`)?.value.toLowerCase() || '';
    const items = document.querySelectorAll(`#filter-values-list-${columna} .filter-value-item:not(.filter-value-select-all)`);
    let visibles = 0;
    items.forEach(item => {
        const texto = item.dataset.valor?.toLowerCase() || '';
        const visible = texto.includes(busqueda);
        item.style.display = visible ? 'flex' : 'none';
        if (visible) visibles++;
    });
    // Mostrar/ocultar "Seleccionar todo" según haya resultados
    const selectAll = document.querySelector(`#filter-values-list-${columna} .filter-value-select-all`);
    if (selectAll) selectAll.style.display = visibles > 0 ? 'flex' : 'none';
}

// Seleccionar/deseleccionar todos los valores
function toggleSelectAllValores(columna, checked) {
    const checkboxes = document.querySelectorAll(`#filter-values-list-${columna} input[type="checkbox"]`);
    checkboxes.forEach(cb => {
        if (cb.closest('.filter-value-item').style.display !== 'none') {
            cb.checked = checked;
        }
    });
}

// Cambiar entre pestañas del popup de filtro
function cambiarTabFiltro(columna, tab) {
    const tabValores = document.getElementById(`filter-tab-valores-${columna}`);
    const tabCondicion = document.getElementById(`filter-tab-condicion-${columna}`);
    const contentValores = document.getElementById(`filter-content-valores-${columna}`);
    const contentCondicion = document.getElementById(`filter-content-condicion-${columna}`);

    if (tab === 'valores') {
        tabValores.classList.add('active');
        tabCondicion.classList.remove('active');
        contentValores.style.display = 'block';
        contentCondicion.style.display = 'none';
        // Limpiar el input de condición al cambiar a valores
        const inputCondicion = document.getElementById(`filter-value-${columna}`);
        if (inputCondicion) inputCondicion.value = '';
    } else {
        tabCondicion.classList.add('active');
        tabValores.classList.remove('active');
        contentCondicion.style.display = 'block';
        contentValores.style.display = 'none';
        // Deseleccionar checkboxes al cambiar a condición
        const checkboxes = document.querySelectorAll(`#filter-values-list-${columna} input[type="checkbox"]`);
        checkboxes.forEach(cb => cb.checked = false);
        // Enfocar el input
        setTimeout(() => document.getElementById(`filter-value-${columna}`)?.focus(), 50);
    }
}
window.cambiarTabFiltro = cambiarTabFiltro;

// Mostrar popup de filtro para una columna
async function mostrarPopupFiltro(columna, elemento) {
    // Cerrar popup anterior si existe
    cerrarPopupFiltro();

    const col = columnasFiltrables.find(c => c.key === columna);
    if (!col) {
        console.error('Columna no encontrada:', columna);
        return;
    }

    console.log('🔽 Abriendo popup filtro para:', columna);

    const operadores = getOperadoresPorTipo(columna);
    const filtroExistente = filtrosColumna.find(f => f.columna === columna);
    const valoresSeleccionados = filtroExistente?.valores || [];
    const tieneValoresSeleccionados = valoresSeleccionados.length > 0;
    const tieneCondicion = filtroExistente?.valor && !tieneValoresSeleccionados;

    // Obtener valores únicos de los datos FILTRADOS (excluyente)
    // Aplicar todos los filtros de columna EXCEPTO el de la columna actual
    let datosFiltrados = [...allStocksData];

    filtrosColumna.forEach(filtro => {
        if (filtro.columna !== columna) {  // No aplicar el filtro de esta columna
            datosFiltrados = datosFiltrados.filter(item => {
                const valorItem = item[filtro.columna];

                // Si tiene valores seleccionados (checkboxes)
                if (filtro.valores && filtro.valores.length > 0) {
                    return filtro.valores.includes(String(valorItem));
                }

                // Si tiene condición (operador + valor)
                const valorFiltro = filtro.valor || '';
                switch (filtro.operador) {
                    case 'contains':
                        return String(valorItem || '').toLowerCase().includes(valorFiltro.toLowerCase());
                    case 'not_contains':
                        return !String(valorItem || '').toLowerCase().includes(valorFiltro.toLowerCase());
                    case 'eq':
                        return String(valorItem || '').toLowerCase() === valorFiltro.toLowerCase();
                    case 'neq':
                        return String(valorItem || '').toLowerCase() !== valorFiltro.toLowerCase();
                    case 'starts':
                        return String(valorItem || '').toLowerCase().startsWith(valorFiltro.toLowerCase());
                    case 'not_starts':
                        return !String(valorItem || '').toLowerCase().startsWith(valorFiltro.toLowerCase());
                    case 'ends':
                        return String(valorItem || '').toLowerCase().endsWith(valorFiltro.toLowerCase());
                    case 'not_ends':
                        return !String(valorItem || '').toLowerCase().endsWith(valorFiltro.toLowerCase());
                    case 'gt':
                        return parseFloat(valorItem || 0) > parseFloat(valorFiltro);
                    case 'gte':
                        return parseFloat(valorItem || 0) >= parseFloat(valorFiltro);
                    case 'lt':
                        return parseFloat(valorItem || 0) < parseFloat(valorFiltro);
                    case 'lte':
                        return parseFloat(valorItem || 0) <= parseFloat(valorFiltro);
                    default:
                        return true;
                }
            });
        }
    });

    const valores = datosFiltrados
        .map(item => item[columna])
        .filter(v => v !== null && v !== undefined && v !== '');
    const valoresUnicos = [...new Set(valores)].sort((a, b) =>
        String(a).localeCompare(String(b), 'es', { numeric: true })
    ).slice(0, 100);

    // Crear el popup
    const popup = document.createElement('div');
    popup.className = 'filter-popup';
    popup.id = `filter-popup-${columna}`;

    popup.innerHTML = `
        <div class="filter-popup-header">
            <span class="filter-popup-icon">${iconoFiltroSVG}</span>
            <span class="filter-popup-title">${col.label}</span>
            <button class="filter-popup-close" onclick="cerrarPopupFiltro()" title="Cerrar">×</button>
        </div>
        <div class="filter-popup-tabs">
            <button class="filter-tab ${!tieneCondicion ? 'active' : ''}" id="filter-tab-valores-${columna}"
                    onclick="cambiarTabFiltro('${columna}', 'valores')">
                <svg viewBox="0 0 16 16" fill="currentColor" width="12" height="12"><path d="M14 1a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1h12zM2 0a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V2a2 2 0 0 0-2-2H2z"/><path d="M10.97 4.97a.75.75 0 0 1 1.071 1.05l-3.992 4.99a.75.75 0 0 1-1.08.02L4.324 8.384a.75.75 0 1 1 1.06-1.06l2.094 2.093 3.473-4.425a.235.235 0 0 1 .02-.022z"/></svg>
                Valores
            </button>
            <button class="filter-tab ${tieneCondicion ? 'active' : ''}" id="filter-tab-condicion-${columna}"
                    onclick="cambiarTabFiltro('${columna}', 'condicion')">
                <svg viewBox="0 0 16 16" fill="currentColor" width="12" height="12"><path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.1zM12 6.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z"/></svg>
                Condición
            </button>
        </div>
        <div class="filter-popup-body">
            <!-- Contenido pestaña VALORES -->
            <div class="filter-tab-content" id="filter-content-valores-${columna}" style="display: ${!tieneCondicion ? 'block' : 'none'};">
                <div class="filter-search-box">
                    <input type="text" class="filter-search-input" id="filter-search-${columna}"
                           placeholder="Buscar..." oninput="filtrarValoresPopup('${columna}')">
                </div>
                ${valoresUnicos.length > 0 ? `
                <div class="filter-popup-values" id="filter-values-list-${columna}">
                    <label class="filter-value-item filter-value-select-all">
                        <input type="checkbox" class="filter-value-checkbox"
                               onchange="toggleSelectAllValores('${columna}', this.checked)">
                        <span class="filter-value-text">(Seleccionar todo)</span>
                    </label>
                    ${valoresUnicos.map(v => `
                        <label class="filter-value-item" data-valor="${String(v).toLowerCase()}">
                            <input type="checkbox" class="filter-value-checkbox" value="${v}"
                                   ${valoresSeleccionados.includes(String(v)) ? 'checked' : ''}>
                            <span class="filter-value-text">${v}</span>
                        </label>
                    `).join('')}
                </div>
                ` : '<p class="filter-no-values">No hay valores disponibles</p>'}
            </div>
            <!-- Contenido pestaña CONDICIÓN -->
            <div class="filter-tab-content" id="filter-content-condicion-${columna}" style="display: ${tieneCondicion ? 'block' : 'none'};">
                <div class="filter-condition-operators">
                    ${operadores.map((op, idx) => `
                        <label class="filter-condition-option ${op.negativo ? 'negativo' : ''} ${op.rango ? 'rango' : ''}">
                            <input type="radio" name="op-${columna}" value="${op.key}"
                                   ${(filtroExistente?.operador === op.key || (!filtroExistente && idx === 0)) ? 'checked' : ''}
                                   onchange="toggleRangoInputs('${columna}', '${op.key}')">
                            <span class="filter-radio-dot"></span>
                            <span>${op.label}</span>
                        </label>
                    `).join('')}
                </div>
                <div class="filter-inputs-container">
                    <input type="text" class="filter-condition-input" id="filter-value-${columna}"
                           placeholder="Escribir valor..." value="${filtroExistente?.valor || ''}"
                           onkeypress="if(event.key==='Enter') aplicarFiltroColumna('${columna}')">
                    <div class="filter-range-inputs" id="filter-range-${columna}" style="display: none;">
                        <input type="number" class="filter-condition-input filter-range-from" id="filter-from-${columna}"
                               placeholder="Desde" value="${filtroExistente?.valorDesde || ''}">
                        <span class="filter-range-separator">y</span>
                        <input type="number" class="filter-condition-input filter-range-to" id="filter-to-${columna}"
                               placeholder="Hasta" value="${filtroExistente?.valorHasta || ''}"
                               onkeypress="if(event.key==='Enter') aplicarFiltroColumna('${columna}')">
                    </div>
                </div>
            </div>
            <!-- Filtros guardados -->
            <div class="filter-saved-section" id="filter-saved-${columna}">
                ${filtrosGuardados.length > 0 ? `
                <div class="filter-saved-header">
                    <span class="filter-saved-title">Filtros guardados</span>
                </div>
                <div class="filter-saved-list">
                    ${filtrosGuardados.map((fg, idx) => `
                        <div class="filter-saved-item" onclick="cargarFiltroGuardado(${idx})">
                            <span class="filter-saved-name">${fg.nombre}</span>
                            <span class="filter-saved-count">${fg.filtros.length} filtros</span>
                            <button class="filter-saved-delete" onclick="event.stopPropagation(); eliminarFiltroGuardado(${idx})" title="Eliminar">×</button>
                        </div>
                    `).join('')}
                </div>
                ` : ''}
        </div>
        <div class="filter-popup-footer">
            <button class="btn-filter-clear" onclick="limpiarFiltroColumna('${columna}')" title="Limpiar">
                <svg viewBox="0 0 16 16" fill="currentColor" width="12" height="12"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/><path fill-rule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z"/></svg>
            </button>
            ${filtrosColumna.length > 0 ? `
            <button class="btn-filter-save" onclick="guardarFiltrosActuales()" title="Guardar filtros actuales">
                <svg viewBox="0 0 16 16" fill="currentColor" width="12" height="12"><path d="M2 1a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H9.5a1 1 0 0 0-1 1v7.293l2.646-2.647a.5.5 0 0 1 .708.708l-3.5 3.5a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L7.5 9.293V2a2 2 0 0 1 2-2H14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2h2.5a.5.5 0 0 1 0 1H2z"/></svg>
            </button>
            ` : ''}
            <button class="btn-filter-apply" onclick="aplicarFiltroColumna('${columna}')" title="Aplicar">
                <svg viewBox="0 0 16 16" fill="currentColor" width="12" height="12"><path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/></svg>
            </button>
        </div>
    `;

    // Posicionar el popup debajo del icono
    const rect = elemento.getBoundingClientRect();

    popup.style.position = 'fixed';
    popup.style.top = `${rect.bottom + 5}px`;
    popup.style.left = `${Math.min(rect.left, window.innerWidth - 280)}px`;
    popup.style.zIndex = '1000';

    document.body.appendChild(popup);
    popupFiltroAbierto = popup;

    // Evitar que clics dentro del popup lo cierren
    popup.addEventListener('click', (e) => {
        e.stopPropagation();
    });

    // Evitar que scroll dentro del popup lo cierre
    popup.addEventListener('scroll', (e) => {
        e.stopPropagation();
    }, true);
}

// Cerrar popup de filtro
function cerrarPopupFiltro() {
    if (popupFiltroAbierto) {
        popupFiltroAbierto.remove();
        popupFiltroAbierto = null;
    }
    // Backup: eliminar CUALQUIER popup de filtro que pueda haber quedado huérfano
    document.querySelectorAll('.filter-popup').forEach(p => p.remove());
}

// Aplicar filtro de una columna
async function aplicarFiltroColumna(columna) {
    // Capturar TODOS los valores ANTES de cerrar el popup (los elementos están dentro del popup)
    const inputValor = document.getElementById(`filter-value-${columna}`);
    const radioSeleccionado = document.querySelector(`input[name="op-${columna}"]:checked`);
    const inputFrom = document.getElementById(`filter-from-${columna}`);
    const inputTo = document.getElementById(`filter-to-${columna}`);

    const valorInput = inputValor?.value.trim() || '';
    const operador = radioSeleccionado?.value || 'contains';
    const esRango = operador === 'between' || operador === 'not_between';
    const valorDesde = inputFrom?.value.trim() || '';
    const valorHasta = inputTo?.value.trim() || '';

    // Obtener valores seleccionados de los checkboxes (excepto "Seleccionar todo")
    const todosCheckboxes = document.querySelectorAll(`#filter-values-list-${columna} .filter-value-item:not(.filter-value-select-all) input[type="checkbox"]`);
    const checkboxesMarcados = document.querySelectorAll(`#filter-values-list-${columna} .filter-value-item:not(.filter-value-select-all) input[type="checkbox"]:checked`);
    const valoresSeleccionados = Array.from(checkboxesMarcados).map(cb => cb.value);
    const todosSeleccionados = todosCheckboxes.length > 0 && todosCheckboxes.length === checkboxesMarcados.length;

    // ⭐ CERRAR POPUP INMEDIATAMENTE (ya capturamos todos los valores)
    cerrarPopupFiltro();

    // Procesar el filtro según el tipo
    if (esRango) {
        if (!valorDesde && !valorHasta) {
            await limpiarFiltroColumna(columna);
            return;
        }
        filtrosColumna = filtrosColumna.filter(f => f.columna !== columna);
        filtrosColumna.push({ columna, operador, valorDesde: valorDesde || null, valorHasta: valorHasta || null });
        console.log(`🔍 Filtro columna: ${columna} ${operador} [${valorDesde} - ${valorHasta}]`);
    } else if (todosSeleccionados) {
        // Si TODOS están seleccionados, quitar el filtro (equivale a "mostrar todo")
        await limpiarFiltroColumna(columna);
        return;
    } else if (valoresSeleccionados.length > 0) {
        filtrosColumna = filtrosColumna.filter(f => f.columna !== columna);
        filtrosColumna.push({ columna, operador: 'in', valores: valoresSeleccionados });
        console.log(`🔍 Filtro columna: ${columna} IN [${valoresSeleccionados.join(', ')}]`);
    } else if (valorInput) {
        filtrosColumna = filtrosColumna.filter(f => f.columna !== columna);
        filtrosColumna.push({ columna, operador, valor: valorInput });
        console.log(`🔍 Filtro columna: ${columna} ${operador} "${valorInput}"`);
    } else {
        // Si no hay valor ni checkboxes seleccionados, limpiar el filtro
        await limpiarFiltroColumna(columna);
        return;
    }

    // Actualizar UI
    renderizarChipsFiltrosColumna();
    actualizarIconosFiltro();

    // Aplicar filtros
    paginaActual = 1;
    await aplicarFiltros();
}

// Toggle inputs de rango (mostrar/ocultar)
function toggleRangoInputs(columna, operador) {
    const rangeContainer = document.getElementById(`filter-range-${columna}`);
    const valueInput = document.getElementById(`filter-value-${columna}`);
    const esRango = operador === 'between' || operador === 'not_between';

    if (rangeContainer && valueInput) {
        rangeContainer.style.display = esRango ? 'flex' : 'none';
        valueInput.style.display = esRango ? 'none' : 'block';
    }
}
window.toggleRangoInputs = toggleRangoInputs;

// Guardar filtros actuales
function guardarFiltrosActuales() {
    if (filtrosColumna.length === 0) {
        UIFeedback.toast(t('filters.noFiltersToSave'), 'warning');
        return;
    }

    const nombre = prompt('Nombre para guardar los filtros:');
    if (!nombre || !nombre.trim()) return;

    const nuevoFiltro = {
        nombre: nombre.trim(),
        filtros: [...filtrosColumna],
        fecha: new Date().toISOString()
    };

    filtrosGuardados.push(nuevoFiltro);
    localStorage.setItem('filtrosGuardados', JSON.stringify(filtrosGuardados));

    cerrarPopupFiltro();
    UIFeedback.toast(t('filters.filtersSaved', {name: nombre}), 'success');
}
window.guardarFiltrosActuales = guardarFiltrosActuales;

// Cargar filtro guardado
async function cargarFiltroGuardado(index) {
    const filtroGuardado = filtrosGuardados[index];
    if (!filtroGuardado) return;

    filtrosColumna = [...filtroGuardado.filtros];

    cerrarPopupFiltro();
    renderizarChipsFiltrosColumna();
    actualizarIconosFiltro();

    paginaActual = 1;
    await aplicarFiltros();

    console.log(`📂 Filtros cargados: ${filtroGuardado.nombre}`);
}
window.cargarFiltroGuardado = cargarFiltroGuardado;

// Eliminar filtro guardado
async function eliminarFiltroGuardado(index) {
    if (!await UIFeedback.confirm({ message: '¿Eliminar este filtro guardado?', type: 'danger' })) return;

    filtrosGuardados.splice(index, 1);
    localStorage.setItem('filtrosGuardados', JSON.stringify(filtrosGuardados));

    cerrarPopupFiltro();
    console.log('🗑️ Filtro guardado eliminado');
}
window.eliminarFiltroGuardado = eliminarFiltroGuardado;

// Limpiar filtro de una columna
async function limpiarFiltroColumna(columna) {
    filtrosColumna = filtrosColumna.filter(f => f.columna !== columna);

    console.log(`🗑️ Filtro columna eliminado: ${columna}`);

    // Cerrar popup
    cerrarPopupFiltro();

    // Actualizar UI
    renderizarChipsFiltrosColumna();
    actualizarIconosFiltro();

    // Aplicar filtros
    paginaActual = 1;
    await aplicarFiltros();
}

// Quitar filtro de columna por índice (desde chips)
async function quitarFiltroColumna(index) {
    filtrosColumna.splice(index, 1);

    console.log(`🗑️ Filtro columna eliminado`);

    // Actualizar UI
    renderizarChipsFiltrosColumna();
    actualizarIconosFiltro();

    // Aplicar filtros
    paginaActual = 1;
    await aplicarFiltros();
}

// Limpiar todos los filtros de columna
async function limpiarTodosFiltrosColumna() {
    filtrosColumna = [];
    filtrosActivos = [];  // También limpiar filtros del panel lateral

    // Limpiar inputs del panel lateral
    const inputsLaterales = ['filter-formato', 'filter-serie', 'filter-calidad', 'filter-color', 'filter-existencias'];
    inputsLaterales.forEach(id => {
        const input = document.getElementById(id);
        if (input) input.value = '';
    });

    // Actualizar UI
    renderizarChipsFiltrosColumna();
    actualizarIconosFiltro();

    // Resetear ordenación
    ordenActual.columna = 'codigo';
    ordenActual.direccion = 'ASC';

    // Recargar datos
    paginaActual = 1;
    await cargarTodos();
}

// Actualizar iconos de filtro en headers (cambiar color si hay filtro activo)
function actualizarIconosFiltro() {
    columnasFiltrables.forEach(col => {
        const icono = document.querySelector(`.column-filter-btn[data-columna="${col.key}"]`);
        if (icono) {
            if (tieneFiltroColumna(col.key)) {
                icono.classList.add('active');
            } else {
                icono.classList.remove('active');
            }
        }
    });
}

// Renderizar chips de filtros de columna
function renderizarChipsFiltrosColumna() {
    const container = document.getElementById('column-filters-chips');
    if (!container) return;

    // Combinar filtros de columna + filtros del panel lateral
    const todosFiltros = [
        ...filtrosColumna.map((f, idx) => ({
            ...f,
            tipo: 'columna',
            index: idx
        })),
        ...filtrosActivos.map((f, idx) => ({
            columna: f.columna,
            operador: 'contains',
            valor: f.valor,
            tipo: 'lateral',
            index: idx
        }))
    ];

    if (todosFiltros.length === 0) {
        container.innerHTML = '';
        container.style.display = 'none';
        return;
    }

    container.style.display = 'flex';

    const chipsHTML = todosFiltros.map((filtro, idx) => {
        const labelColumna = columnasFiltrables.find(c => c.key === filtro.columna)?.label || filtro.columna;
        const onclickFn = filtro.tipo === 'columna'
            ? `quitarFiltroColumna(${filtro.index})`
            : `quitarFiltro(${filtro.index})`;

        // Determinar si es operador negativo
        const esNegativo = filtro.operador?.startsWith('not_') || filtro.operador === 'neq';
        const chipClass = esNegativo ? 'filter-chip filter-chip-negative' : 'filter-chip';

        // Formatear valor según tipo de filtro
        if (filtro.operador === 'in' && filtro.valores) {
            // Multi-selección
            const count = filtro.valores.length;
            const valorMostrar = count <= 2
                ? filtro.valores.join(', ')
                : `${filtro.valores[0]}, ${filtro.valores[1]}... (+${count - 2})`;
            return `
                <span class="filter-chip filter-chip-multi">
                    <span class="filter-chip-column">${labelColumna}:</span>
                    <span class="filter-chip-operator">es uno de</span>
                    <span class="filter-chip-value" title="${filtro.valores.join(', ')}">${valorMostrar}</span>
                    <span class="filter-chip-remove" onclick="${onclickFn}">✕</span>
                </span>
            `;
        } else if (filtro.operador === 'between' || filtro.operador === 'not_between') {
            // Rango
            const desde = filtro.valorDesde || '∞';
            const hasta = filtro.valorHasta || '∞';
            const labelOperador = filtro.operador === 'between' ? 'entre' : 'no entre';
            return `
                <span class="${chipClass}">
                    <span class="filter-chip-column">${labelColumna}:</span>
                    <span class="filter-chip-operator">${labelOperador}</span>
                    <span class="filter-chip-value">${desde} y ${hasta}</span>
                    <span class="filter-chip-remove" onclick="${onclickFn}">✕</span>
                </span>
            `;
        } else {
            // Filtro normal (texto/número)
            const labelOperador = getLabelOperador(filtro.operador);
            return `
                <span class="${chipClass}">
                    <span class="filter-chip-column">${labelColumna}:</span>
                    <span class="filter-chip-operator">${labelOperador.toLowerCase()}</span>
                    <span class="filter-chip-value" title="${filtro.valor}">"${filtro.valor}"</span>
                    <span class="filter-chip-remove" onclick="${onclickFn}">✕</span>
                </span>
            `;
        }
    }).join('');

    container.innerHTML = chipsHTML + `
        <button class="btn-icon btn-icon-ghost btn-icon-sm" onclick="limpiarTodosFiltrosColumna()" title="Limpiar todo">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
    `;
}

// Aplicar filtros (siempre en frontend - datos ya cargados)
async function aplicarFiltros() {
    aplicarFiltrosFrontend();
}

// Aplicar filtros en frontend (cuando no hay paginación backend)
function aplicarFiltrosFrontend() {
    let datosFiltrados = [...allStocksData];

    // Aplicar filtros de columna (con operadores)
    filtrosColumna.forEach(filtro => {
        datosFiltrados = datosFiltrados.filter(item => {
            const valorItem = (item[filtro.columna] || '').toString();
            const valorItemLower = valorItem.toLowerCase();
            const valorNumerico = parseFloat(valorItem);

            // Operador 'in' para multi-selección de valores
            if (filtro.operador === 'in' && filtro.valores) {
                return filtro.valores.some(v =>
                    valorItemLower === v.toLowerCase()
                );
            }

            // Operadores de rango (between)
            if (filtro.operador === 'between' || filtro.operador === 'not_between') {
                const desde = filtro.valorDesde ? parseFloat(filtro.valorDesde) : -Infinity;
                const hasta = filtro.valorHasta ? parseFloat(filtro.valorHasta) : Infinity;
                const dentroRango = valorNumerico >= desde && valorNumerico <= hasta;
                return filtro.operador === 'between' ? dentroRango : !dentroRango;
            }

            const valorBuscar = (filtro.valor || '').toLowerCase();

            switch (filtro.operador) {
                // Operadores de texto positivos
                case 'eq':
                    return valorItemLower === valorBuscar;
                case 'contains':
                    return valorItemLower.includes(valorBuscar);
                case 'starts':
                    return valorItemLower.startsWith(valorBuscar);
                case 'ends':
                    return valorItemLower.endsWith(valorBuscar);

                // Operadores de texto negativos
                case 'neq':
                    return valorItemLower !== valorBuscar;
                case 'not_contains':
                    return !valorItemLower.includes(valorBuscar);
                case 'not_starts':
                    return !valorItemLower.startsWith(valorBuscar);
                case 'not_ends':
                    return !valorItemLower.endsWith(valorBuscar);

                // Operadores numéricos
                case 'gt':
                    return valorNumerico > parseFloat(filtro.valor);
                case 'gte':
                    return valorNumerico >= parseFloat(filtro.valor);
                case 'lt':
                    return valorNumerico < parseFloat(filtro.valor);
                case 'lte':
                    return valorNumerico <= parseFloat(filtro.valor);

                default:
                    return valorItemLower.includes(valorBuscar);
            }
        });
    });

    // Aplicar filtros del panel lateral (siempre usa "contiene")
    filtrosActivos.forEach(filtro => {
        const valorBuscar = filtro.valor.toLowerCase();
        datosFiltrados = datosFiltrados.filter(item => {
            const valorItem = (item[filtro.columna] || '').toString().toLowerCase();
            return valorItem.includes(valorBuscar);
        });
    });

    stocksData = datosFiltrados;
    totalItems = datosFiltrados.length;
    mostrarTabla(stocksData);

    if (gridConImagenes) {
        mostrarPaginacion();
    } else {
        ocultarPaginacion();
    }
}

// Generar HTML del contenedor de chips de filtros (sin barra de añadir)
function generarContenedorChips() {
    return `
        <div class="column-filters-chips" id="column-filters-chips" style="display: none;"></div>
    `;
}

// Mantener compatibilidad: Añadir un filtro desde panel lateral
async function agregarFiltro() {
    // Esta función se usa desde el panel lateral
    // Los filtros se añaden desde buscarStocks()
}

// Quitar un filtro del panel lateral por índice
async function quitarFiltro(index) {
    filtrosActivos.splice(index, 1);

    console.log(`🗑️ Filtro lateral eliminado`);

    // Actualizar UI de chips
    renderizarChipsFiltrosColumna();

    // Aplicar filtros
    paginaActual = 1;
    await aplicarFiltros();
}

// Mantener compatibilidad
function renderizarChipsFiltros() {
    renderizarChipsFiltrosColumna();
}

// Cerrar popup al hacer clic fuera
document.addEventListener('click', (e) => {
    if (popupFiltroAbierto && !popupFiltroAbierto.contains(e.target) &&
        !e.target.classList.contains('column-filter-btn')) {
        cerrarPopupFiltro();
    }
});

// Cerrar popup con Escape
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && popupFiltroAbierto) {
        cerrarPopupFiltro();
    }
});

// Cerrar popup al hacer scroll (solo si es scroll fuera del popup)
window.addEventListener('scroll', (e) => {
    if (popupFiltroAbierto) {
        // No cerrar si el scroll es dentro del popup
        if (popupFiltroAbierto.contains(e.target)) {
            return;
        }
        cerrarPopupFiltro();
    }
}, true);  // Capture phase para detectar scroll en cualquier elemento

// Buscar por código (desde URL ?buscar=...)
async function buscarPorCodigo(codigo) {
    try {
        mostrarCargandoInline();
        const params = new URLSearchParams();
        addEmpresaToParams(params);
        params.append('codigo', codigo);

        const response = await fetch(`${API_URL}/api/stocks/search?${params}`, {
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' }
        });

        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

        const data = await response.json();
        if (Array.isArray(data)) {
            allStocksData = data;
            totalItems = data.length;
        } else {
            allStocksData = data.data || [];
            totalItems = data.total || allStocksData.length;
        }

        filtrosColumna = [];
        filtrosActivos = [];
        renderizarChipsFiltrosColumna();
        actualizarIconosFiltro();

        paginaActual = 1;
        stocksData = allStocksData;
        mostrarTabla(stocksData);
        mostrarDatos();
        mostrarCargando(false);

        if (allStocksData.length > 0) cargarFavoritos(allStocksData);
    } catch (error) {
        console.error('Error buscando por código:', error);
        mostrarCargando(false);
        mostrarEstadoInicial();
    }
}

// Buscar con filtros (panel lateral) - Llama al backend con filtros
async function buscarStocks() {
    try {
        // Obtener filtros del panel lateral
        const descripcion = document.getElementById('filter-descripcion') ? document.getElementById('filter-descripcion').value.trim() : '';
        const formato = document.getElementById('filter-formato').value.trim();
        const serie = document.getElementById('filter-serie').value.trim();
        const calidadEl = document.getElementById('filter-calidad');
        const calidad = calidadEl && calidadEl.offsetParent !== null ? calidadEl.value.trim() : '';
        const colorEl = document.getElementById('filter-color');
        const color = colorEl && colorEl.offsetParent !== null ? colorEl.value.trim() : '';
        const existencias_min = document.getElementById('filter-existencias').value.trim();
        const tipoProdEl = document.getElementById('filter-tipo-producto');
        const tipo_producto = tipoProdEl && tipoProdEl.offsetParent !== null ? tipoProdEl.value.trim() : '';

        // Recoger descripción pendiente de búsqueda por voz (si existe)
        const descripcionVoz = window._vozDescripcion || null;
        window._vozDescripcion = null;
        const descripcionFinal = descripcion || descripcionVoz || '';

        // Verificar si hay algún filtro
        const hayFiltros = formato || serie || calidad || color || existencias_min || descripcionFinal || tipo_producto;

        // Si no hay filtros, cargar todos los datos
        if (!hayFiltros) {
            console.log('🔍 Sin filtros, cargando todos...');
            await cargarTodos();
            return;
        }

        mostrarCargandoInline();

        // Construir parámetros para el backend
        const params = new URLSearchParams();
        addEmpresaToParams(params);

        if (formato) params.append('formato', formato);
        if (serie) params.append('serie', serie);
        if (calidad) params.append('calidad', calidad);
        if (color) params.append('color', color);
        if (existencias_min) params.append('existencias_min', existencias_min);
        if (tipo_producto) params.append('tipo_producto', tipo_producto);
        if (descripcionFinal) params.append('descripcion', descripcionFinal);

        console.log('🔍 Buscando con filtros:', params.toString());

        const response = await fetch(`${API_URL}/api/stocks/search?${params}`, {
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();

        // Guardar datos (puede ser array directo o paginado)
        if (Array.isArray(data)) {
            allStocksData = data;
            totalItems = data.length;
        } else {
            allStocksData = data.data || [];
            totalItems = data.total || allStocksData.length;
        }

        console.log('✅ Búsqueda completada:', totalItems, 'registros');

        // Limpiar filtros de columna del grid (nueva búsqueda)
        filtrosColumna = [];
        filtrosActivos = [];
        renderizarChipsFiltrosColumna();
        actualizarIconosFiltro();

        // Mostrar datos
        paginaActual = 1;
        stocksData = allStocksData;
        mostrarTabla(stocksData);
        mostrarDatos();

        mostrarCargando(false);

        // Cargar favoritos del usuario para los items visibles
        if (allStocksData.length > 0) cargarFavoritos(allStocksData);
    } catch (error) {
        console.error('❌ Error en búsqueda:', error);
        mostrarCargando(false);
        allStocksData = [];
        stocksData = [];
        totalItems = 0;
        mostrarTabla([]);
    }
}

// Limpiar filtros (panel lateral + barra de filtros)
function limpiarFiltros() {
    // Limpiar filtros laterales (inputs)
    ['filter-descripcion', 'filter-formato', 'filter-serie', 'filter-calidad', 'filter-color', 'filter-existencias', 'filter-tipo-producto'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });

    // Limpiar filtros activos (panel lateral y columnas)
    filtrosActivos = [];
    filtrosColumna = [];
    renderizarChipsFiltrosColumna();
    actualizarIconosFiltro();

    // Resetear ordenación
    ordenActual.columna = 'codigo';
    ordenActual.direccion = 'ASC';

    // Limpiar datos en memoria y mostrar estado inicial
    allStocksData = [];
    stocksData = [];
    totalItems = 0;
    paginaActual = 1;
    mostrarEstadoInicial();
}

// El toggle del panel de filtros vive en sidebar.js (lo comparten todas las paginas)

function mostrarTabla(stocks) {
    const container = document.getElementById('table-container');

    if (!stocks || stocks.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">📦</div>
                <h3>${t('empty.noResults')}</h3>
                <p>${t('empty.tryOtherFilters')}</p>
            </div>
        `;
        return;
    }

    // Si gridConImagenes está activo, mostrar vista de tarjetas con imagen prominente
    if (gridConImagenes) {
        const htmlGrid = `
            <div class="stock-grid-images">
                ${stocks.map(stock => `
                    <div class="stock-image-card" onclick='verDetalle(${JSON.stringify(stock).replace(/'/g, "&apos;")})'>
                        <div class="stock-image-card-img">
                            <img class="stock-thumb" data-codigo="${stock.codigo}"
                                 src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="
                                 alt="${stock.descripcion}" loading="lazy">
                        </div>
                        <div class="stock-image-card-info">
                            <div class="stock-image-card-code">${stock.codigo}</div>
                            <div class="stock-image-card-desc" title="${stock.descripcion}">${stock.descripcion}</div>
                            <div class="stock-image-card-details">
                                ${stock.formato || '-'} | ${stock.calidad || '-'} | ${stock.tono || '-'}/${stock.calibre || '-'}${stock.unidadescaja ? ` | ${formatearCantidadEmpaquetado(stock.unidadescaja)} ${stock.unidad || 'PZ'}/Caj` : ''}${stock.pallet ? ` | ${stock.pallet}` : ''}
                            </div>
                            <div class="stock-image-card-stock">
                                ${getBadgeWithUnit(stock.existencias, stock.unidad)}
                                ${mostrarPrecios && stock.precio != null ? `<span class="badge badge-price">${formatearPrecio(stock.precio)}</span>` : ''}
                            </div>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
        container.innerHTML = htmlGrid;
        initImageObserver();
        return;
    }

    // Icono SVG de ordenación
    const iconoOrdenASC = `<svg class="sort-arrow" viewBox="0 0 10 6" fill="currentColor"><path d="M5 0L10 6H0L5 0Z"/></svg>`;
    const iconoOrdenDESC = `<svg class="sort-arrow" viewBox="0 0 10 6" fill="currentColor"><path d="M5 6L0 0H10L5 6Z"/></svg>`;
    const iconoOrdenNeutro = `<svg class="sort-arrow neutral" viewBox="0 0 10 14" fill="currentColor"><path d="M5 0L10 5H0L5 0Z M5 14L0 9H10L5 14Z"/></svg>`;

    // Icono SVG de filtro (embudo)
    const iconoFiltro = `<svg class="filter-icon-svg" viewBox="0 0 16 16" fill="currentColor"><path d="M1.5 1.5A.5.5 0 0 1 2 1h12a.5.5 0 0 1 .5.5v2a.5.5 0 0 1-.128.334L10 8.692V13.5a.5.5 0 0 1-.342.474l-3 1A.5.5 0 0 1 6 14.5V8.692L1.628 3.834A.5.5 0 0 1 1.5 3.5v-2z"/></svg>`;

    // Función helper para generar icono de ordenación
    const getOrdenIcono = (columna) => {
        if (ordenActual.columna === columna) {
            return ordenActual.direccion === 'ASC' ? iconoOrdenASC : iconoOrdenDESC;
        }
        return iconoOrdenNeutro;
    };

    // Verificar si la columna es filtrable (debe estar en columnasFiltrables Y ser visible)
    const esColumnaFiltrable = (columna) => {
        return columnasFiltrables.some(c => c.key === columna) && esColumnaVisible(columna);
    };

    // Mapeo de columnas a labels i18n
    // Añadir/quitar columna precio dinámicamente según parámetro
    if (mostrarPrecios && !ordenColumnas.includes('precio')) {
        ordenColumnas.push('precio');
    } else if (!mostrarPrecios && ordenColumnas.includes('precio')) {
        ordenColumnas = ordenColumnas.filter(c => c !== 'precio');
    }
    // Asegurar que tipo_producto está en ordenColumnas (se filtrará si no es visible)
    if (!ordenColumnas.includes('tipo_producto')) {
        const idxExist = ordenColumnas.indexOf('existencias');
        if (idxExist !== -1) ordenColumnas.splice(idxExist, 0, 'tipo_producto');
        else ordenColumnas.push('tipo_producto');
    }

    // Filtrar columnas según visibilidad (columnas opcionales + precios)
    const columnasVisibles = ordenColumnas.filter(c => esColumnaVisible(c));

    const columnLabels = {
        'codigo': t('table.code'),
        'descripcion': t('table.description'),
        'formato': t('table.format'),
        'color': t('table.color'),
        'calidad': t('table.quality'),
        'tono': t('table.tone'),
        'calibre': t('table.caliber'),
        'tipo_producto': t('table.productType'),
        'existencias': t('table.stock')
    };
    if (mostrarPrecios) {
        columnLabels['precio'] = t('table.price');
    }

    // Función helper para generar header con ordenación, filtro y drag & drop
    const getHeaderConOrden = (columna, label) => {
        const esColumnaActual = ordenActual.columna === columna;
        const tieneFiltro = tieneFiltroColumna(columna);
        const puedeFiltrarse = esColumnaFiltrable(columna);

        return `
            <div class="column-header-wrapper">
                <span class="drag-handle" title="Arrastrar para reordenar">⋮⋮</span>
                <div class="sortable-header ${esColumnaActual ? 'active' : ''}" onclick="ordenarPorColumna('${columna}')">
                    <span class="header-label">${label}</span>
                    <span class="sort-icon ${esColumnaActual ? 'active' : ''}">${getOrdenIcono(columna)}</span>
                </div>
                ${puedeFiltrarse ? `
                    <button class="column-filter-btn ${tieneFiltro ? 'active' : ''}"
                          data-columna="${columna}"
                          onclick="event.stopPropagation(); mostrarPopupFiltro('${columna}', this)"
                          title="Filtrar por ${label}">${iconoFiltro}</button>
                ` : ''}
            </div>
        `;
    };

    // Función para obtener valor de celda formateado
    const getCellValue = (stock, columna) => {
        if (columna === 'codigo') return `<strong>${stock.codigo}</strong>`;
        if (columna === 'existencias') return getBadgeWithUnit(stock.existencias, stock.unidad);
        if (columna === 'precio') return stock.precio != null ? `<strong>${formatearPrecio(stock.precio)}</strong>` : '-';
        return stock[columna] || '-';
    };

    // Generar headers dinámicamente según columnasVisibles
    const headersHtml = columnasVisibles.map(col =>
        `<th class="sortable-th" draggable="true"
             data-columna="${col}"
             style="${anchoColumnas[col] ? `width: ${anchoColumnas[col]}px; min-width: ${anchoColumnas[col]}px;` : ''}"
             ondragstart="iniciarArrastre(event, '${col}')"
             ondragover="permitirSoltar(event)"
             ondragenter="entrarArrastre(event)"
             ondragleave="salirArrastre(event)"
             ondrop="soltarColumna(event, '${col}')"
             ondragend="finalizarArrastre(event)">${getHeaderConOrden(col, columnLabels[col])}<div class="column-resize-handle" onmousedown="iniciarResize(event, '${col}')"></div></th>`
    ).join('') + `<th>${t('table.action')}</th>`;

    // Iconos SVG para botones de acción
    const iconoVer = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
    const iconoCarrito = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/><line x1="12" y1="9" x2="12" y2="15"/><line x1="9" y1="12" x2="15" y2="12"/></svg>`;

    // Generar filas dinámicamente según columnasVisibles
    const rowsHtml = stocks.map(stock =>
        `<tr>${columnasVisibles.map(col => `<td>${getCellValue(stock, col)}</td>`).join('')}
            <td class="actions-cell">
                <button class="btn-icon btn-icon-primary" onclick='verDetalle(${JSON.stringify(stock).replace(/'/g, "&apos;")})' title="${t('table.view')}">
                    ${iconoVer}
                </button>${propuestasHabilitadas ? `<button class="btn-icon btn-icon-secondary" onclick='agregarAlCarrito(${JSON.stringify(stock).replace(/'/g, "&apos;")})' title="${t('table.addToCart')}">
                    ${iconoCarrito}
                </button>` : ''}${getHeartIcon(stock)}
            </td>
        </tr>`
    ).join('');

    // Vista normal: chips de filtros + tabla en desktop, tarjetas en móvil
    const html = `
        <!-- Chips de filtros activos -->
        ${generarContenedorChips()}

        <!-- Vista de tabla para desktop -->
        <div class="stock-table-wrapper">
            <div class="table-scroll-container">
                <table class="stock-table-advanced">
                    <thead>
                        <tr class="header-row">${headersHtml}</tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
        </div>

        <!-- Vista de tarjetas para móvil -->
        <div class="cards-container">
            ${stocks.map(stock => `
                <div class="stock-card">
                    <div class="stock-card-header">
                        <div class="stock-card-title">${stock.descripcion}</div>
                        ${getBadgeWithUnit(stock.existencias, stock.unidad)}
                    </div>
                    <div class="stock-card-body">
                        <div class="stock-card-field">
                            <span class="stock-card-label">${t('cards.code')}</span>
                            <span class="stock-card-value">${stock.codigo}</span>
                        </div>
                        <div class="stock-card-field">
                            <span class="stock-card-label">${t('cards.format')}</span>
                            <span class="stock-card-value">${stock.formato || '-'}</span>
                        </div>
                        ${esColumnaVisible('tipo_producto') && stock.tipo_producto ? `<div class="stock-card-field">
                            <span class="stock-card-label">${t('cards.productType')}</span>
                            <span class="stock-card-value">${stock.tipo_producto}</span>
                        </div>` : ''}
                        <div class="stock-card-field">
                            <span class="stock-card-label">${t('cards.model')}</span>
                            <span class="stock-card-value">${stock.serie || '-'}</span>
                        </div>
                        ${esColumnaVisible('color') ? `<div class="stock-card-field">
                            <span class="stock-card-label">${t('cards.color')}</span>
                            <span class="stock-card-value">${stock.color || '-'}</span>
                        </div>` : ''}
                        ${esColumnaVisible('calidad') ? `<div class="stock-card-field">
                            <span class="stock-card-label">${t('cards.quality')}</span>
                            <span class="stock-card-value">${stock.calidad || '-'}</span>
                        </div>` : ''}
                        ${esColumnaVisible('tono') ? `<div class="stock-card-field">
                            <span class="stock-card-label">${t('cards.tone')}</span>
                            <span class="stock-card-value">${stock.tono || '-'}</span>
                        </div>` : ''}
                        ${esColumnaVisible('calibre') ? `<div class="stock-card-field">
                            <span class="stock-card-label">${t('cards.caliber')}</span>
                            <span class="stock-card-value">${stock.calibre || '-'}</span>
                        </div>` : ''}
                        ${mostrarPrecios && stock.precio != null ? `
                        <div class="stock-card-field">
                            <span class="stock-card-label">${t('cards.price')}</span>
                            <span class="stock-card-value"><strong>${formatearPrecio(stock.precio)}</strong></span>
                        </div>
                        ` : ''}
                    </div>
                    <div class="stock-card-footer">
                        <button class="btn-icon btn-icon-primary" title="${t('cards.viewDetail')}"
                                onclick='verDetalle(${JSON.stringify(stock).replace(/'/g, "&apos;")})'>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        </button>
                        ${propuestasHabilitadas ? `<button class="btn-icon btn-icon-secondary" title="${t('cards.addToCart')}"
                                onclick='agregarAlCarrito(${JSON.stringify(stock).replace(/'/g, "&apos;")})'>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/><line x1="12" y1="9" x2="12" y2="15"/><line x1="9" y1="12" x2="15" y2="12"/></svg>
                        </button>` : ''}
                        ${getHeartIcon(stock)}
                    </div>
                </div>
            `).join('')}
        </div>

        <!-- Footer con total de registros (visible en ambas vistas) -->
        <div class="grid-footer" id="stock-grid-footer"></div>
    `;

    container.innerHTML = html;

    // Re-renderizar los chips de filtros activos
    renderizarChipsFiltros();
}


// Ver detalle en modal
async function verDetalle(stock) {
    const modal = document.getElementById('detail-modal');
    const content = document.getElementById('detail-content');

    // Registrar vista del artículo (fire-and-forget)
    try { fetch(`${API_URL}/api/stocks/${encodeURIComponent(stock.codigo)}/view`, { method: 'POST', credentials: 'include' }); } catch(e) {}

    // Formatear existencias con separador de miles
    const existenciasFormatted = parseFloat(stock.existencias).toLocaleString('es-ES', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    // Mostrar modal con datos básicos y loading para imágenes
    // Orden: 1) Fotos  2) Ficha técnica  3) Botones acción  4) Empaquetado  5) Detalles (groupbox)  6) Cerrar
    content.innerHTML = `
        <div id="detail-imagenes" class="detail-imagenes">
            <div class="detail-imagenes-loading">${t('detail.loadingImages')}</div>
        </div>
        <div class="detail-stock-badge">
            ${getBadgeWithUnit(stock.existencias, stock.unidad)}
        </div>
        <div id="detail-ficha-tecnica" class="detail-ficha-tecnica" style="display: none;"></div>
        <div class="detail-actions" style="display: flex; flex-direction: column; gap: 8px; align-items: center; margin: 10px 0;">
            <div style="display: flex; gap: 10px; justify-content: center;">
                ${propuestasHabilitadas ? `
                <button data-accion="carrito" class="btn-icon btn-icon-secondary" style="width: 44px; height: 44px;" title="${t('detail.addToCart')}"
                        onclick="agregarAlCarritoDesdeDetalle()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/><line x1="12" y1="9" x2="12" y2="15"/><line x1="9" y1="12" x2="15" y2="12"/></svg>
                </button>
                ` : ''}
                ${getHeartIcon(stock)}
                <button data-accion="cerrar" class="btn-icon" style="width: 44px; height: 44px; background: #6c757d; color: white;" title="${t('common.close')}" onclick="cerrarModal()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
            </div>
            <div style="display: flex; gap: 10px; justify-content: center;">
                <button data-accion="consulta" class="btn-icon" style="width: 44px; height: 44px; background: #2196F3; color: white;" title="${t('inquiry.askQuestion')}"
                        onclick="window.abrirModalConsulta()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22">
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                    </svg>
                </button>
                ${whatsappConfig.habilitado ? `
                <button data-accion="whatsapp" class="btn-icon" style="width: 44px; height: 44px; background: #25D366; color: white;" title="${t('inquiry.whatsapp')}"
                        onclick="window.abrirWhatsApp()">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="22" height="22">
                        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                    </svg>
                </button>
                ` : ''}
            </div>
        </div>
        ${stock.unidadescaja || stock.cajaspallet || stock.pesocaja || stock.pesopallet || stock.piezascaja ? `
        <div class="detail-packaging-section">
            <div class="detail-packaging-title">${t('detail.packaging')}</div>
            <div class="detail-packaging-grid">
                ${stock.unidadescaja ? `
                <div class="detail-packaging-item" data-pack="unidades-caja">
                    <div class="detail-packaging-icon">📦</div>
                    <div class="detail-packaging-info">
                        <div class="detail-packaging-label">${t('detail.unitsPerBox')}</div>
                        <div class="detail-packaging-value">${formatearCantidadEmpaquetado(stock.unidadescaja)} ${stock.unidad || ''}</div>
                    </div>
                </div>
                ` : ''}
                ${stock.piezascaja && stock.unidad && stock.unidad.toUpperCase() !== 'PZ' ? `
                <div class="detail-packaging-item" data-pack="piezas-caja">
                    <div class="detail-packaging-icon">🧱</div>
                    <div class="detail-packaging-info">
                        <div class="detail-packaging-label">${t('detail.piecesPerBox')}</div>
                        <div class="detail-packaging-value">${formatearCantidadEmpaquetado(stock.piezascaja)} PZ</div>
                    </div>
                </div>
                ` : ''}
                ${stock.cajaspallet ? `
                <div class="detail-packaging-item" data-pack="cajas-palet">
                    <div class="detail-packaging-icon">🏗️</div>
                    <div class="detail-packaging-info">
                        <div class="detail-packaging-label">${t('detail.boxesPerPallet')}</div>
                        <div class="detail-packaging-value">${formatearCantidadEmpaquetado(stock.cajaspallet)}</div>
                    </div>
                </div>
                ` : ''}
                ${stock.unidadescaja && stock.cajaspallet ? `
                <div class="detail-packaging-item" data-pack="unidades-palet">
                    <div class="detail-packaging-icon">📊</div>
                    <div class="detail-packaging-info">
                        <div class="detail-packaging-label">${t('detail.unitsPerPallet')}</div>
                        <div class="detail-packaging-value">${(() => {
                    const decimalesUnidadesCaja = getDecimalPlaces(stock.unidadescaja);
                    const unidadesPallet = stock.unidadescaja * stock.cajaspallet;
                    const unidadesPalletRedondeado = redondearADecimales(unidadesPallet, decimalesUnidadesCaja);
                    return parseFloat(unidadesPalletRedondeado).toLocaleString('es-ES', {
                        minimumFractionDigits: decimalesUnidadesCaja,
                        maximumFractionDigits: decimalesUnidadesCaja
                    });
                })()} ${stock.unidad || ''}</div>
                    </div>
                </div>
                ` : ''}
                ${stock.pesocaja ? `
                <div class="detail-packaging-item" data-pack="peso-caja">
                    <div class="detail-packaging-icon">⚖️</div>
                    <div class="detail-packaging-info">
                        <div class="detail-packaging-label">${t('detail.weightPerBox')}</div>
                        <div class="detail-packaging-value">${stock.pesocaja.toLocaleString('es-ES', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                })} kg</div>
                    </div>
                </div>
                ` : ''}
                ${stock.pesopallet ? `
                <div class="detail-packaging-item" data-pack="peso-palet">
                    <div class="detail-packaging-icon">🏋️</div>
                    <div class="detail-packaging-info">
                        <div class="detail-packaging-label">${t('detail.weightPerPallet')}</div>
                        <div class="detail-packaging-value">${stock.pesopallet.toLocaleString('es-ES', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                })} kg</div>
                    </div>
                </div>
                ` : ''}
            </div>
        </div>
        ` : ''}
        <div class="detail-groupbox">
            <div class="detail-groupbox-title">${t('detail.details')}</div>
            <div class="detail-groupbox-content">
                <div class="detail-item">
                    <span class="detail-label">${t('detail.code')}:</span>
                    <span class="detail-value">${stock.codigo}</span>
                </div>
                ${stock.ean13 ? `
                <div class="detail-item">
                    <span class="detail-label">${t('detail.ean13')}:</span>
                    <span class="detail-value">${stock.ean13}</span>
                </div>
                ` : ''}
                <div class="detail-item">
                    <span class="detail-label">${t('detail.description')}:</span>
                    <span class="detail-value">${stock.descripcion}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">${t('detail.format')}:</span>
                    <span class="detail-value">${stock.formato || '-'}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">${t('detail.model')}:</span>
                    <span class="detail-value">${stock.serie || '-'}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">${t('detail.color')}:</span>
                    <span class="detail-value">${stock.color || '-'}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">${t('detail.quality')}:</span>
                    <span class="detail-value">${stock.calidad || '-'}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">${t('detail.tone')}:</span>
                    <span class="detail-value">${stock.tono || '-'}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">${t('detail.caliber')}:</span>
                    <span class="detail-value">${stock.calibre || '-'}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">${t('detail.pallet')}:</span>
                    <span class="detail-value">${stock.pallet || '-'}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">${t('detail.box')}:</span>
                    <span class="detail-value">${stock.caja || '-'}</span>
                </div>
                <div class="detail-item">
                    <span class="detail-label">${t('detail.stock')}:</span>
                    <span class="detail-value"><strong>${existenciasFormatted} ${stock.unidad || ''}</strong></span>
                </div>
                ${mostrarPrecios && stock.precio != null ? `
                <div class="detail-item">
                    <span class="detail-label">${t('detail.price')}:</span>
                    <span class="detail-value"><strong style="color: var(--primary); font-size: 1.1em;">${formatearPrecio(stock.precio)}</strong></span>
                </div>
                ` : ''}
            </div>
        </div>
    `;

    // Guardar referencia al stock actual para el botón del carrito
    window.stockActualDetalle = stock;

    // Tema Cristacer: la maqueta lleva el nombre del producto en la cabecera y
    // los botones de accion junto a el. Se mueven los nodos ya creados (conservan
    // sus onclick); el resto de la reordenacion se hace con "order" en el CSS.
    // Los demas temas no se tocan.
    if (document.documentElement.getAttribute('data-color-theme') === 'cristacer') {
        const header = modal.querySelector('.modal-header');
        const titulo = header ? header.querySelector('h2') : null;
        const acciones = content.querySelector('.detail-actions');
        const btnCerrar = header ? header.querySelector('.modal-close') : null;
        if (titulo) titulo.textContent = stock.descripcion || '';
        if (header && acciones && btnCerrar) header.insertBefore(acciones, btnCerrar);
    }

    modal.style.display = 'flex';

    // Cargar imágenes del artículo
    try {
        const response = await fetch(`${API_URL}/api/stocks/${encodeURIComponent(stock.codigo)}/imagenes`, {
            credentials: 'include'
        });

        const imagenesContainer = document.getElementById('detail-imagenes');

        if (response.ok) {
            const imagenes = await response.json();

            if (imagenes.length > 0) {
                let imagenesHtml = `<div class="detail-label" style="width:100%; margin-bottom: 10px;">${t('detail.images')}:</div>`;
                imagenesHtml += '<div class="detail-imagenes-grid">';
                imagenes.forEach((img, index) => {
                    imagenesHtml += `
                        <div class="detail-imagen-item" onclick="ampliarImagen('${img.imagen}')">
                            <img src="data:image/jpeg;base64,${img.imagen}" alt="${t('detail.imageAlt', { number: index + 1 })}">
                        </div>
                    `;
                });
                imagenesHtml += '</div>';
                imagenesContainer.innerHTML = imagenesHtml;
            } else {
                imagenesContainer.innerHTML = `<div class="detail-no-imagenes">${t('detail.noImages')}</div>`;
            }
        } else {
            imagenesContainer.innerHTML = `<div class="detail-no-imagenes">${t('detail.noImages')}</div>`;
        }
    } catch (error) {
        console.error('Error al cargar imágenes:', error);
        document.getElementById('detail-imagenes').innerHTML = `<div class="detail-no-imagenes">${t('detail.errorLoadingImages')}</div>`;
    }

    // Cargar ficha técnica si existe
    try {
        const fichaTecnicaParams = stock.tono ? `?tono=${encodeURIComponent(stock.tono)}` : '';
        const fichaTecnicaResponse = await fetch(`${API_URL}/api/stocks/${encodeURIComponent(stock.codigo)}/ficha-tecnica${fichaTecnicaParams}`, {
            credentials: 'include'
        });

        const fichaContainer = document.getElementById('detail-ficha-tecnica');

        if (fichaTecnicaResponse.ok) {
            const fichaTecnicaData = await fichaTecnicaResponse.json();
            if (fichaTecnicaData && fichaTecnicaData.ficha) {
                fichaContainer.style.display = 'block';
                fichaContainer.innerHTML = `
                    <div class="ficha-tecnica-block" style="border: 1px solid var(--border); border-radius: 8px; padding: 15px; margin-top: 15px;">
                        <div class="detail-label" style="margin-bottom: 12px;">${t('detail.technicalSheet')}:</div>
                        <a href="data:application/pdf;base64,${fichaTecnicaData.ficha}"
                           download="ficha_tecnica_${stock.codigo}.pdf"
                           class="btn-download-ficha"
                           style="display: inline-flex; align-items: center; gap: 8px; padding: 10px 20px; background: #FF5722; color: white; text-decoration: none; border-radius: 6px; font-size: 14px;">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                                <polyline points="7 10 12 15 17 10"></polyline>
                                <line x1="12" y1="15" x2="12" y2="3"></line>
                            </svg>
                            ${t('detail.downloadPdf')}
                        </a>
                    </div>
                `;
            }
        }
    } catch (error) {
        console.error('Error al cargar ficha técnica:', error);
    }
}

// Ampliar imagen en modal
function ampliarImagen(base64) {
    const modalImg = document.createElement('div');
    modalImg.className = 'imagen-modal-overlay';
    modalImg.innerHTML = `
        <div class="imagen-modal-content" onclick="event.stopPropagation()">
            <img src="data:image/jpeg;base64,${base64}" alt="Imagen ampliada">
            <button class="imagen-modal-close" onclick="this.parentElement.parentElement.remove()">✕</button>
        </div>
    `;
    modalImg.onclick = () => modalImg.remove();
    document.body.appendChild(modalImg);
}

function cerrarModal() {
    document.getElementById('detail-modal').style.display = 'none';
}

// Agregar al carrito desde el modal de detalle
function agregarAlCarritoDesdeDetalle() {
    if (window.stockActualDetalle) {
        window.agregandoDesdeDetalle = true;  // Flag para cerrar modal de detalle después
        agregarAlCarrito(window.stockActualDetalle);
    }
}

// ==================== CONSULTAS SOBRE PRODUCTOS ====================

// Abrir modal de consulta
function abrirModalConsulta() {
    const stock = window.stockActualDetalle;
    if (!stock) return;

    // Crear modal si no existe
    let modal = document.getElementById('inquiry-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'inquiry-modal';
        modal.className = 'modal-overlay';
        document.body.appendChild(modal);
    }

    // Pre-rellenar datos del usuario si está logueado
    const userName = currentUser?.full_name || '';
    const userEmail = currentUser?.email || '';

    modal.innerHTML = `
        <div class="modal-content" style="max-width: 500px;">
            <div class="modal-header" style="background: linear-gradient(135deg, #2196F3 0%, #1565C0 100%); padding: 20px; border-radius: 8px 8px 0 0;">
                <h2 style="margin: 0; color: white; font-size: 1.3em;">${t('inquiry.title')}</h2>
                <button class="modal-close" onclick="cerrarModalConsulta()" style="background: none; border: none; color: white; font-size: 1.5em; cursor: pointer; position: absolute; right: 15px; top: 15px;">&times;</button>
            </div>
            <div style="padding: 20px;">
                <p style="color: #666; margin-bottom: 15px;">${t('inquiry.subtitle')}</p>

                <div style="background: #f5f5f5; padding: 12px; border-radius: 6px; margin-bottom: 20px;">
                    <strong>${stock.codigo}</strong> - ${stock.descripcion || ''}
                    <br><small style="color: #666;">${stock.formato || ''} | ${stock.calidad || ''} | ${stock.tono || ''} | ${stock.calibre || ''}</small>
                </div>

                <form id="inquiry-form" onsubmit="enviarConsulta(event)">
                    <div style="margin-bottom: 15px;">
                        <label style="display: block; margin-bottom: 5px; font-weight: 500;">${t('inquiry.name')} *</label>
                        <input type="text" id="inquiry-name" value="${userName}" required
                               style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 6px; box-sizing: border-box;">
                    </div>

                    <div style="margin-bottom: 15px;">
                        <label style="display: block; margin-bottom: 5px; font-weight: 500;">${t('inquiry.email')} *</label>
                        <input type="email" id="inquiry-email" value="${userEmail}" required
                               style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 6px; box-sizing: border-box;">
                    </div>

                    <div style="margin-bottom: 15px;">
                        <label style="display: block; margin-bottom: 5px; font-weight: 500;">${t('inquiry.phone')}</label>
                        <input type="tel" id="inquiry-phone"
                               style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 6px; box-sizing: border-box;">
                    </div>

                    <div style="margin-bottom: 20px;">
                        <label style="display: block; margin-bottom: 5px; font-weight: 500;">${t('inquiry.message')} *</label>
                        <textarea id="inquiry-message" rows="4" required
                                  placeholder="${t('inquiry.messagePlaceholder')}"
                                  style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 6px; box-sizing: border-box; resize: vertical;"></textarea>
                    </div>

                    <div style="display: flex; gap: 10px; justify-content: flex-end;">
                        <button type="button" onclick="cerrarModalConsulta()"
                                style="padding: 12px 24px; border: 1px solid #ddd; background: white; border-radius: 6px; cursor: pointer;">
                            ${t('common.cancel')}
                        </button>
                        <button type="submit" id="inquiry-submit-btn"
                                style="padding: 12px 24px; background: #2196F3; color: white; border: none; border-radius: 6px; cursor: pointer;">
                            ${t('inquiry.send')}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    `;

    modal.style.display = 'flex';
}

// Cerrar modal de consulta
function cerrarModalConsulta() {
    const modal = document.getElementById('inquiry-modal');
    if (modal) {
        modal.style.display = 'none';
    }
}

// Enviar consulta
async function enviarConsulta(event) {
    event.preventDefault();

    const stock = window.stockActualDetalle;
    if (!stock) return;

    const nombre = document.getElementById('inquiry-name').value.trim();
    const email = document.getElementById('inquiry-email').value.trim();
    const telefono = document.getElementById('inquiry-phone').value.trim();
    const mensaje = document.getElementById('inquiry-message').value.trim();

    // Validar campos requeridos
    if (!nombre || !email || !mensaje) {
        UIFeedback.toast(t('inquiry.requiredFields'), 'warning');
        return;
    }

    // Validar email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        UIFeedback.toast(t('inquiry.invalidEmail'), 'warning');
        return;
    }

    const submitBtn = document.getElementById('inquiry-submit-btn');
    const originalText = submitBtn.textContent;
    submitBtn.textContent = t('inquiry.sending');
    submitBtn.disabled = true;

    try {
        const empresaId = localStorage.getItem('empresa_id') || '1';
        const response = await fetchWithCsrf(`${API_URL}/api/consultas?empresa_id=${empresaId}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
                codigo_producto: stock.codigo,
                descripcion_producto: stock.descripcion,
                formato: stock.formato,
                calidad: stock.calidad,
                color: stock.color,
                tono: stock.tono,
                calibre: stock.calibre,
                nombre_cliente: nombre,
                email_cliente: email,
                telefono_cliente: telefono,
                mensaje: mensaje
            })
        });

        const data = await response.json();

        if (data.success) {
            UIFeedback.toast(t('inquiry.success'), 'success');
            cerrarModalConsulta();
            cerrarModal();  // Cerrar también el modal de detalle
        } else {
            UIFeedback.toast(t('inquiry.error') + ': ' + (data.error || ''), 'error');
        }
    } catch (error) {
        console.error('Error al enviar consulta:', error);
        UIFeedback.toast(t('inquiry.error'), 'error');
    } finally {
        submitBtn.textContent = originalText;
        submitBtn.disabled = false;
    }
}

// Abrir WhatsApp con mensaje pre-rellenado
function abrirWhatsApp() {
    const stock = window.stockActualDetalle;
    if (!stock || !whatsappConfig.numero) return;

    // Construir mensaje con los datos del producto
    const mensaje = t('inquiry.whatsappMessage', {
        code: stock.codigo,
        description: stock.descripcion || '-',
        format: stock.formato || '-',
        quality: stock.calidad || '-',
        tone: stock.tono || '-',
        caliber: stock.calibre || '-'
    });

    // Codificar mensaje para URL
    const mensajeCodificado = encodeURIComponent(mensaje);

    // Abrir WhatsApp (web o app según dispositivo)
    const url = `https://wa.me/${whatsappConfig.numero}?text=${mensajeCodificado}`;
    window.open(url, '_blank');
}

// Exponer funciones de consulta en window para acceso desde HTML dinámico
window.abrirModalConsulta = abrirModalConsulta;
window.cerrarModalConsulta = cerrarModalConsulta;
window.enviarConsulta = enviarConsulta;
window.abrirWhatsApp = abrirWhatsApp;

// ==================== UTILIDADES ====================

// Badge con unidad incluida y formato de miles
function getBadgeWithUnit(existencias, unidad) {
    const num = parseFloat(existencias);
    let badgeClass = 'badge-success';

    if (num < 100) badgeClass = 'badge-danger';
    else if (num < 500) badgeClass = 'badge-warning';

    const unidadText = unidad ? ` ${unidad}` : '';
    // Formatear con separador de miles
    const numFormatted = num.toLocaleString('es-ES', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
    return `<span class="badge ${badgeClass}">${numFormatted}${unidadText}</span>`;
}

function formatNumber(num) {
    return new Intl.NumberFormat('es-ES', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(num);
}

function mostrarCargando(mostrar = true) {
    let overlay = document.getElementById('cargando-overlay');

    if (mostrar) {
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'cargando-overlay';
            overlay.innerHTML = `
                <div class="cargando-content">
                    <div class="cargando-spinner"></div>
                    <p>${(() => { const txt = t('common.loadingStocks'); return txt && !txt.includes('.') ? txt : 'Cargando stocks...'; })()}</p>
                </div>
            `;
            document.body.appendChild(overlay);
        }
        overlay.style.display = 'flex';
    } else {
        if (overlay) {
            overlay.style.display = 'none';
        }
    }
}

function mostrarError(mensaje) {
    document.getElementById('table-container').innerHTML = `
        <div class="error-message">
            <strong>⚠️ Error:</strong> ${mensaje}
        </div>
    `;
}

// ==================== FUNCIONES DEL CARRITO ====================

// Cargar carrito desde el servidor
async function cargarCarrito() {
    try {
        const response = await fetch(`${API_URL}/api/carrito`, {
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        if (response.ok) {
            carrito = await response.json();
            actualizarContadorCarrito();
        }
    } catch (error) {
        console.error('Error al cargar carrito:', error);
    }
}

// Función helper para obtener cantidad de decimales de un número
function getDecimalPlaces(num) {
    if (!num || num === 0) return 0;
    const numStr = num.toString();
    if (numStr.indexOf('.') === -1) return 0;
    return numStr.split('.')[1].length;
}

// Función helper para formatear números con la precisión adecuada
function formatearCantidadEmpaquetado(cantidad) {
    if (!cantidad || cantidad === 0) return '0';

    // Detectar decimales del número
    const decimales = getDecimalPlaces(cantidad);

    // Formatear con los decimales detectados
    return parseFloat(cantidad).toLocaleString('es-ES', {
        minimumFractionDigits: decimales,
        maximumFractionDigits: decimales
    });
}

// Función helper para redondear números a un número específico de decimales
function redondearADecimales(numero, decimales) {
    if (decimales === 0) {
        return Math.round(numero);
    }
    const factor = Math.pow(10, decimales);
    return Math.round(numero * factor) / factor;
}

// Modal para pedir cantidad con botones + y -
function mostrarModalCantidad(stock) {
    const existenciasFormatted = parseFloat(stock.existencias).toLocaleString('es-ES', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    // Formatear cantidades de empaquetado con precisión correcta
    const decimalesEmpaquetado = getDecimalPlaces(stock.unidadescaja || 0);
    const unidadesCajaFormatted = stock.unidadescaja ? formatearCantidadEmpaquetado(stock.unidadescaja) : '0';

    // Calcular y redondear unidades por pallet para evitar errores de punto flotante
    let unidadesPallet = 0;
    if (stock.cajaspallet && stock.unidadescaja) {
        unidadesPallet = stock.cajaspallet * stock.unidadescaja;
        unidadesPallet = redondearADecimales(unidadesPallet, decimalesEmpaquetado);
    }
    const unidadesPalletFormatted = unidadesPallet > 0 ? formatearCantidadEmpaquetado(unidadesPallet) : '0';

    // Crear modal
    const modalHTML = `
        <div class="quantity-modal-overlay" id="quantity-modal-overlay">
            <div class="quantity-modal">
                <div class="quantity-modal-header">
                    <h3>${t('cart.addToCart')}</h3>
                    <button class="quantity-modal-close" onclick="cerrarModalCantidad()">✕</button>
                </div>

                <div class="quantity-modal-body">
                    <div class="quantity-product-info">
                        <div class="quantity-product-title">${stock.descripcion}</div>
                        <div class="quantity-product-details">
                            <span class="quantity-detail-item"><strong>${t('table.code')}:</strong> ${stock.codigo}</span>
                            ${stock.formato ? `<span class="quantity-detail-item"><strong>${t('table.format')}:</strong> ${stock.formato}</span>` : ''}
                            ${stock.calidad ? `<span class="quantity-detail-item"><strong>${t('table.quality')}:</strong> ${stock.calidad}</span>` : ''}
                            ${stock.tono ? `<span class="quantity-detail-item"><strong>${t('table.tone')}:</strong> ${stock.tono}</span>` : ''}
                            ${stock.calibre ? `<span class="quantity-detail-item"><strong>${t('table.caliber')}:</strong> ${stock.calibre}</span>` : ''}
                        </div>
                        <div class="quantity-stock-info">
                            <span class="quantity-stock-label">${t('table.stock')}:</span>
                            <span class="quantity-stock-value">${existenciasFormatted} ${stock.unidad || ''}</span>
                        </div>
                    </div>

                    <div class="quantity-input-section">
                        <label class="quantity-label">${t('cart.quantity')}:</label>
                        ${stock.unidadescaja && stock.unidadescaja > 0 ? `
                        <div class="quantity-unit-toggle" style="display:flex;gap:4px;margin-bottom:8px;">
                            <button id="unit-btn-unidad" class="quantity-package-btn quantity-package-btn-primary" onclick="setUnidadEntrada('unidad')" style="flex:1;padding:4px 8px;font-size:0.8rem;">${stock.unidad || 'M2'}</button>
                            <button id="unit-btn-caja" class="quantity-package-btn" onclick="setUnidadEntrada('caja')" style="flex:1;padding:4px 8px;font-size:0.8rem;">${t('cart.box') || 'Cajas'}</button>
                        </div>
                        ` : ''}
                        <div class="quantity-control">
                            <button class="quantity-btn quantity-btn-minus" onclick="cambiarCantidadSmart(-1)">−</button>
                            <input type="number"
                                   id="quantity-input"
                                   class="quantity-input"
                                   value="0"
                                   min="0"
                                   step="any">
                            <button class="quantity-btn quantity-btn-plus" onclick="cambiarCantidadSmart(1)">+</button>
                        </div>
                        <div class="quantity-quick-buttons">
                            ${stock.unidadescaja && stock.unidadescaja > 0 ? `
                                <div class="quantity-package-group">
                                    <span class="quantity-package-label">${t('cart.box')}: ${unidadesCajaFormatted} ${stock.unidad || ''}</span>
                                    <div class="quantity-package-controls">
                                        <button class="quantity-package-btn" onclick="cambiarCantidadPorUnidad(-${stock.unidadescaja})" title="Restar 1 caja">
                                            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                                                <path d="M3 8H13" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                                            </svg>
                                        </button>
                                        <button class="quantity-package-btn quantity-package-btn-primary" onclick="cambiarCantidadPorUnidad(${stock.unidadescaja})" title="Agregar 1 caja">
                                            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                                                <path d="M8 3V13M3 8H13" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                                            </svg>
                                        </button>
                                    </div>
                                </div>
                            ` : ''}
                            ${unidadesPallet > 0 ? `
                                <div class="quantity-package-group">
                                    <span class="quantity-package-label">${t('cart.pallet')}: ${unidadesPalletFormatted} ${stock.unidad || ''}</span>
                                    <div class="quantity-package-controls">
                                        <button class="quantity-package-btn" onclick="cambiarCantidadPorUnidad(-${unidadesPallet})" title="Restar 1 palet">
                                            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                                                <path d="M3 8H13" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                                            </svg>
                                        </button>
                                        <button class="quantity-package-btn quantity-package-btn-primary" onclick="cambiarCantidadPorUnidad(${unidadesPallet})" title="Agregar 1 palet">
                                            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                                                <path d="M8 3V13M3 8H13" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                                            </svg>
                                        </button>
                                    </div>
                                </div>
                            ` : ''}
                        </div>
                    </div>
                </div>

                <div class="quantity-modal-footer">
                    <button class="quantity-btn-cancel" onclick="cerrarModalCantidad()" title="${t('common.cancel')}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                    <button class="quantity-btn-confirm" onclick="confirmarAgregarAlCarrito()" title="${t('cart.addToCart')}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" width="20" height="20"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/><line x1="12" y1="9" x2="12" y2="15"/><line x1="9" y1="12" x2="15" y2="12"/></svg>
                    </button>
                </div>
            </div>
        </div>
    `;

    // Guardar stock actual en variable global temporal con información de decimales
    window.stockTemporal = stock;
    window.stockTemporal.decimalesEmpaquetado = getDecimalPlaces(stock.unidadescaja || 0);

    // Agregar modal al DOM
    document.body.insertAdjacentHTML('beforeend', modalHTML);

    // Focus en el input
    setTimeout(() => {
        document.getElementById('quantity-input').select();
    }, 100);
}

// Cambiar cantidad con botones + y -
function cambiarCantidad(delta) {
    const input = document.getElementById('quantity-input');
    const maxStock = parseFloat(input.max);
    let currentValue = parseFloat(input.value) || 0;

    currentValue += delta;

    // Obtener decimales de precisión desde el stock temporal
    const decimalesPrecision = window.stockTemporal?.decimalesEmpaquetado || 0;

    // Redondear para evitar errores de punto flotante
    currentValue = redondearADecimales(currentValue, decimalesPrecision);

    // Validar límites
    if (currentValue < 0) currentValue = 0;
    if (currentValue > maxStock) currentValue = maxStock;

    input.value = currentValue;
    input.focus();
}

// Unidad de entrada: 'unidad' (M2/ML/etc) o 'caja'
window._unidadEntrada = 'unidad';

function cambiarCantidadSmart(dir) {
    const stock = window.stockTemporal;
    if (window._unidadEntrada === 'unidad' && stock && stock.unidadescaja > 0) {
        // En modo M2: cada clic = 1 caja en m2
        cambiarCantidadPorUnidad(dir * stock.unidadescaja);
    } else {
        // En modo Cajas: cada clic = 1 caja
        cambiarCantidad(dir);
    }
}

function setUnidadEntrada(modo) {
    window._unidadEntrada = modo;
    const btnUnidad = document.getElementById('unit-btn-unidad');
    const btnCaja = document.getElementById('unit-btn-caja');
    if (btnUnidad && btnCaja) {
        if (modo === 'caja') {
            btnCaja.classList.add('quantity-package-btn-primary');
            btnUnidad.classList.remove('quantity-package-btn-primary');
        } else {
            btnUnidad.classList.add('quantity-package-btn-primary');
            btnCaja.classList.remove('quantity-package-btn-primary');
        }
    }
    // Resetear input al cambiar modo
    const input = document.getElementById('quantity-input');
    if (input) input.value = 0;
}

// Cambiar cantidad por unidades de empaquetado (caja/pallet)
function cambiarCantidadPorUnidad(unidades) {
    const input = document.getElementById('quantity-input');
    const maxStock = parseFloat(input.max);
    let currentValue = parseFloat(input.value) || 0;

    // Calcular nueva cantidad
    let newValue = currentValue + unidades;

    // Obtener decimales de precisión desde el stock temporal
    const decimalesPrecision = window.stockTemporal?.decimalesEmpaquetado || 0;

    // Redondear al número correcto de decimales para evitar errores de punto flotante
    newValue = redondearADecimales(newValue, decimalesPrecision);

    // Validar límites
    if (newValue < 0) {
        newValue = 0;
    }

    if (newValue > maxStock) {
        // Si excede el stock, mostrar alerta y establecer el máximo
        const unidadNombre = unidades > 0 ?
            (unidades > 100 ? t('cart.pallet') : t('cart.box')) :
            (Math.abs(unidades) > 100 ? t('cart.pallet') : t('cart.box'));

        UIFeedback.toast(t('cart.exceedsStock', {
            requested: newValue,
            available: maxStock
        }), 'warning');
        newValue = maxStock;
    }

    input.value = newValue;
    input.focus();
}

// Establecer cantidad directa (para botones rápidos)
function setCantidad(cantidad) {
    const input = document.getElementById('quantity-input');
    const maxStock = parseFloat(input.max);

    if (cantidad > maxStock) {
        UIFeedback.toast(t('cart.exceedsStock', { requested: cantidad, available: maxStock }), 'warning');
        input.value = maxStock;
    } else {
        input.value = cantidad;
    }
    input.focus();
}

// Cerrar modal de cantidad
function cerrarModalCantidad() {
    const modal = document.getElementById('quantity-modal-overlay');
    if (modal) {
        modal.remove();
    }
    window.stockTemporal = null;
    window.agregandoDesdeDetalle = false;  // Reset flag al cancelar
    window._unidadEntrada = 'unidad';  // Reset unidad de entrada
}

// Confirmar y agregar al carrito
async function confirmarAgregarAlCarrito() {
    const input = document.getElementById('quantity-input');
    let cantidadNum = parseFloat(input.value);
    const stock = window.stockTemporal;

    // Si el usuario introdujo en cajas, convertir a unidades (M2, ML, etc)
    if (window._unidadEntrada === 'caja' && stock && stock.unidadescaja > 0) {
        cantidadNum = redondearADecimales(cantidadNum * stock.unidadescaja, getDecimalPlaces(stock.unidadescaja));
    }

    if (!stock) {
        UIFeedback.toast(t('common.error') + ': ' + t('cart.noProductSelected'), 'error');
        return;
    }

    if (isNaN(cantidadNum) || cantidadNum <= 0) {
        UIFeedback.toast(t('cart.invalidQuantity'), 'warning');
        input.focus();
        return;
    }

    if (cantidadNum > stock.existencias) {
        UIFeedback.toast(t('cart.exceedsStock', { requested: cantidadNum, available: stock.existencias }), 'warning');
        input.focus();
        return;
    }

    // Guardar flag antes de cerrar modal (cerrarModalCantidad lo resetea)
    const desdeDetalle = window.agregandoDesdeDetalle;

    // Cerrar modal
    cerrarModalCantidad();

    // Agregar al carrito
    try {
        const response = await fetchWithCsrf(`${API_URL}/api/carrito/add`, {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                codigo: stock.codigo,
                descripcion: stock.descripcion,
                formato: stock.formato,
                calidad: stock.calidad,
                color: stock.color,
                tono: stock.tono,
                calibre: stock.calibre,
                pallet: stock.pallet,
                tipo_pallet: stock.tipo_pallet || '',
                caja: stock.caja,
                existencias: stock.existencias,
                unidad: stock.unidad,
                cantidad_solicitada: cantidadNum
            })
        });

        if (response.ok) {
            const data = await response.json();
            carrito = data.carrito;
            actualizarContadorCarrito();

            // Si se agregó desde el modal de detalle, cerrarlo
            if (desdeDetalle) {
                cerrarModal();
            }

            UIFeedback.toast(t('cart.addedSuccess', { quantity: cantidadNum, unit: stock.unidad || '' }), 'success');
        } else {
            UIFeedback.toast(t('cart.addError'), 'error');
        }
    } catch (error) {
        console.error('Error al agregar al carrito:', error);
        UIFeedback.toast(t('cart.addError'), 'error');
    }
}

// Agregar producto al carrito (versión con modal moderno)
async function agregarAlCarrito(stock) {
    mostrarModalCantidad(stock);
}

// Actualizar contador del carrito
function actualizarContadorCarrito() {
    const badge = document.getElementById('carrito-badge');
    if (badge) {
        badge.textContent = carrito.length;
        badge.style.display = carrito.length > 0 ? 'inline-block' : 'none';
    }
}

// Ver carrito
function verCarrito() {
    if (carrito.length === 0) {
        UIFeedback.toast(t('cart.empty'), 'warning');
        return;
    }

    const modal = document.getElementById('carrito-modal');
    const content = document.getElementById('carrito-content');

    let html = '<div class="carrito-items">';

    carrito.forEach((item, index) => {
        // Formatear existencias y cantidad con separador de miles
        const existenciasFormatted = parseFloat(item.existencias).toLocaleString('es-ES', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
        const cantidadFormatted = parseFloat(item.cantidad_solicitada).toLocaleString('es-ES', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });

        html += `
            <div class="carrito-item">
                <div class="carrito-item-info">
                    <strong>${item.codigo}</strong> - ${item.descripcion}<br>
                    <small>${t('cart.format')}: ${item.formato || '-'} | ${t('cart.quality')}: ${item.calidad || '-'} | ${t('cart.tone')}: ${item.tono || '-'} | ${t('cart.caliber')}: ${item.calibre || '-'}</small><br>
                    <small>${t('cart.pallet')}: ${item.pallet || '-'} | ${t('cart.box')}: ${item.caja || '-'}</small><br>
                    <small>${t('cart.availableStock')}: ${existenciasFormatted} ${item.unidad || ''}</small>
                </div>
                <div class="carrito-item-cantidad">
                    <strong>${t('cart.requested')}:</strong>
                    <div class="cantidad-value">${cantidadFormatted} ${item.unidad || ''}</div>
                </div>
                <div class="carrito-item-actions">
                    <button class="btn-icon btn-icon-danger btn-icon-sm" onclick="eliminarDelCarrito(${index})" title="${t('cart.remove')}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
                    </button>
                </div>
            </div>
        `;
    });

    html += '</div>';
    html += `
        <div class="carrito-footer">
            <button class="btn-icon btn-icon-danger" onclick="vaciarCarrito()" title="${t('cart.clearCart')}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
            </button>
            <button class="btn-icon btn-icon-primary" onclick="mostrarFormularioEnvio()" title="${t('cart.sendRequest')}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
            </button>
        </div>
    `;

    content.innerHTML = html;
    modal.style.display = 'flex';
}

// Eliminar del carrito por índice
async function eliminarDelCarrito(index) {
    if (!await UIFeedback.confirm({ message: t('cart.confirmRemove'), type: 'danger' })) return;

    try {
        const response = await fetchWithCsrf(`${API_URL}/api/carrito/remove/${index}`, {
            method: 'DELETE',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        if (response.ok) {
            const data = await response.json();
            carrito = data.carrito;
            actualizarContadorCarrito();

            if (carrito.length === 0) {
                cerrarCarrito();
                UIFeedback.toast(t('cart.emptyNow'), 'info');
            } else {
                verCarrito();
            }
        } else {
            UIFeedback.toast(t('cart.removeError'), 'error');
        }
    } catch (error) {
        console.error('Error al eliminar del carrito:', error);
        UIFeedback.toast(t('cart.removeError'), 'error');
    }
}

// Vaciar carrito
async function vaciarCarrito() {
    if (!await UIFeedback.confirm({ message: t('cart.confirmClear'), type: 'danger' })) return;

    try {
        const response = await fetchWithCsrf(`${API_URL}/api/carrito/clear`, {
            method: 'DELETE',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        if (response.ok) {
            carrito = [];
            actualizarContadorCarrito();
            cerrarCarrito();
            UIFeedback.toast(t('cart.cleared'), 'success');
        }
    } catch (error) {
        console.error('Error al vaciar carrito:', error);
    }
}

// Mostrar formulario de envío
function mostrarFormularioEnvio() {
    const content = document.getElementById('carrito-content');

    // Pre-llenar cliente si el usuario tiene uno asignado
    const clientePreseleccionado = currentUser?.cliente_id?.trim() || '';
    const clienteNombrePreseleccionado = currentUser?.cliente_razon?.trim() || '';
    const companyName = currentUser?.company_name || '';
    const esAdminClientes = currentUser?.administrador_clientes || false;

    // Determinar si mostrar el buscador de clientes o el cliente preseleccionado
    // Si es admin de clientes, puede cambiar el cliente aunque tenga uno pre-asignado
    const tieneClienteAsignado = !!clientePreseleccionado && !esAdminClientes;
    // Admin clientes con cliente pre-asignado: mostrar seleccionado pero permitir cambiar
    const adminConClientePre = esAdminClientes && !!clientePreseleccionado;
    // Usuario sin cliente y sin permiso de admin clientes: no puede buscar clientes
    const sinClienteYsinPermiso = !clientePreseleccionado && !esAdminClientes;

    // HTML para el campo de empresa del usuario (solo si no tiene cliente asignado)
    const companyNameHtml = (!tieneClienteAsignado && !adminConClientePre && companyName) ? `
        <div class="form-group">
            <label>${t('shipping.companyLabel') || 'Empresa'}:</label>
            <div class="company-info-display">
                <span class="company-name-value">${companyName}</span>
            </div>
            <p class="form-help form-help-info">${t('shipping.companyInfo') || 'Nombre de tu empresa (informativo)'}</p>
        </div>
    ` : '';

    content.innerHTML = `
        <div class="envio-form">
            <h3>${t('shipping.title')}</h3>
            <p>${t('shipping.description')}</p>
            ${companyNameHtml}
            ${sinClienteYsinPermiso ? `
                <input type="hidden" id="cliente-id-envio" value="">
                <input type="hidden" id="company-name-envio" value="${companyName}">
            ` : `
            <div class="form-group">
                <label>${t('shipping.clientLabel') || 'Cliente'}:</label>
                <div class="client-search-container">
                    <div class="client-search-input-wrapper" id="client-search-wrapper-envio" style="${(tieneClienteAsignado || adminConClientePre) ? 'display:none' : ''}">
                        <input type="text" id="client-search-envio" placeholder="${t('shipping.clientPlaceholder') || 'Buscar cliente...'}" autocomplete="off">
                        <span class="client-search-icon">🔍</span>
                    </div>
                    <div class="client-suggestions" id="client-suggestions-envio"></div>
                    <div class="client-selected${(tieneClienteAsignado || adminConClientePre) ? ' show' : ''}" id="client-selected-envio" style="${(tieneClienteAsignado || adminConClientePre) ? '' : 'display:none'}">
                        <div class="client-selected-info">
                            <span class="client-selected-code" id="selected-client-code-envio">${clientePreseleccionado}</span>
                            <span class="client-selected-name" id="selected-client-name-envio">${clienteNombrePreseleccionado}</span>
                        </div>
                        ${tieneClienteAsignado ? '' : `<button type="button" class="client-clear-btn" onclick="clearClientSelectionEnvio()" title="${t('common.clear') || 'Limpiar'}">×</button>`}
                    </div>
                </div>
                <input type="hidden" id="cliente-id-envio" value="${clientePreseleccionado}">
                <input type="hidden" id="company-name-envio" value="${companyName}">
                <p class="form-help">${tieneClienteAsignado ? (t('shipping.clientAssigned') || 'Cliente asignado a tu usuario') : (t('shipping.clientHelp') || 'Escribe al menos 3 caracteres para buscar')}</p>
            </div>
            `}
            <div class="form-group">
                <label>${t('shipping.referenceLabel')}:</label>
                <input type="text" id="referencia-envio" maxlength="100" placeholder="${t('shipping.referencePlaceholder')}">
            </div>
            <div class="form-group">
                <label>${t('shipping.commentsLabel')}:</label>
                <textarea id="comentarios-envio" rows="4" placeholder="${t('shipping.commentsPlaceholder')}"></textarea>
            </div>
            <div class="form-group checkbox-group">
                <label class="checkbox-label">
                    <input type="checkbox" id="enviar-copia" checked>
                    <span>${t('shipping.sendCopy')}</span>
                </label>
            </div>
            ${firmaHabilitada ? `
            <div class="form-group checkbox-group">
                <label class="checkbox-label">
                    <input type="checkbox" id="firmar-propuesta" onchange="togglePanelFirma(this.checked)">
                    <span>${t('shipping.signProposal') || 'Firmar la propuesta'}</span>
                </label>
            </div>
            <div class="signature-panel" id="signature-panel" style="display: none;">
                <label>${t('shipping.signatureLabel') || 'Panel de firma'}:</label>
                <div class="signature-canvas-container">
                    <canvas id="signature-canvas" width="600" height="250"></canvas>
                </div>
                <div class="signature-actions">
                    <button type="button" class="btn-icon btn-icon-secondary btn-icon-sm" onclick="limpiarFirma()" title="${t('shipping.clearSignature') || 'Limpiar'}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
                    </button>
                </div>
            </div>
            ` : ''}
            <div class="carrito-footer">
                <button class="btn-icon btn-icon-secondary" onclick="verCarrito()" title="${t('shipping.back')}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m15 18-6-6 6-6"/></svg>
                </button>
                <button class="btn-icon btn-icon-primary" onclick="enviarSolicitud()" title="${t('shipping.send')}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                </button>
            </div>
        </div>
    `;

    // Inicializar autocomplete del cliente
    initClientAutocompleteEnvio();
}

// Enviar solicitud
async function enviarSolicitud() {
    const referencia = document.getElementById('referencia-envio').value;
    const comentarios = document.getElementById('comentarios-envio').value;
    const enviarCopia = document.getElementById('enviar-copia').checked;
    const cliente_id = document.getElementById('cliente-id-envio').value;
    const company_name = document.getElementById('company-name-envio')?.value || '';
    const empresa_id = getEmpresaId(); // Multi-empresa support
    const firmarPropuesta = document.getElementById('firmar-propuesta')?.checked || false;
    const firmaData = firmarPropuesta ? getSignatureData() : null;

    // Validar firma si está marcado el checkbox
    if (firmarPropuesta && !firmaData) {
        UIFeedback.toast(t('shipping.signatureRequired') || 'Debe firmar la propuesta antes de enviar', 'warning');
        return;
    }

    if (!await UIFeedback.confirm({ message: t('shipping.confirmSend') })) return;

    // Mostrar indicador de envio
    mostrarEnviando(true);

    try {
        const response = await fetchWithCsrf(`${API_URL}/api/carrito/enviar`, {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                referencia,
                comentarios,
                empresa_id,
                enviar_copia: enviarCopia,
                cliente_id,
                company_name,
                firma: firmaData
            })
        });

        // Ocultar indicador de envio
        mostrarEnviando(false);

        if (response.ok) {
            UIFeedback.toast(t('shipping.success'), 'success');
            carrito = [];
            actualizarContadorCarrito();
            cerrarCarrito();
        } else {
            const error = await response.json();
            UIFeedback.toast(t('shipping.error', { error: error.error }), 'error');
        }
    } catch (error) {
        // Ocultar indicador de envio en caso de error
        mostrarEnviando(false);
        console.error('Error al enviar solicitud:', error);
        UIFeedback.toast(t('shipping.sendError'), 'error');
    }
}

// Mostrar/ocultar indicador de envio
let _dbErrorShown = false;
function showDatabaseConnectionError() {
    if (_dbErrorShown) return; // Evitar múltiples modales
    _dbErrorShown = true;
    const modal = document.createElement('div');
    modal.id = 'db-connection-error-modal';
    modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;z-index:10000;backdrop-filter:blur(4px);';
    modal.innerHTML = `
        <div style="background:var(--bg-primary, #fff);border-radius:16px;padding:40px;max-width:440px;width:90%;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,0.3);">
            <div style="font-size:56px;margin-bottom:16px;">⚠️</div>
            <h2 style="margin:0 0 12px;color:var(--text-primary, #333);font-size:1.3rem;">
                ${t('auth.connectionErrorTitle') || 'Error de conexión'}
            </h2>
            <p style="color:var(--text-secondary, #666);margin:0 0 24px;line-height:1.5;">
                ${t('auth.connectionErrorMessage') || 'No se puede conectar con el servidor de datos. Es posible que el servicio esté temporalmente no disponible.'}
            </p>
            <p style="color:var(--text-secondary, #888);margin:0 0 24px;font-size:0.85rem;">
                ${t('auth.connectionErrorHint') || 'Inténtalo de nuevo en unos minutos. Si el problema persiste, contacta con el administrador.'}
            </p>
            <button onclick="document.getElementById('db-connection-error-modal').remove(); _dbErrorShown=false;"
                    style="background:var(--primary, #FF4338);color:#fff;border:none;padding:12px 32px;border-radius:8px;font-size:1rem;cursor:pointer;font-weight:600;">
                ${t('common.accept') || 'Aceptar'}
            </button>
        </div>
    `;
    document.body.appendChild(modal);
}

function mostrarEnviando(mostrar) {
    let overlay = document.getElementById('enviando-overlay');

    if (mostrar) {
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'enviando-overlay';
            overlay.innerHTML = `
                <div class="enviando-content">
                    <div class="enviando-spinner"></div>
                    <p>${t('shipping.sending') || 'Enviando solicitud...'}</p>
                </div>
            `;
            document.body.appendChild(overlay);
        }
        overlay.style.display = 'flex';
    } else {
        if (overlay) {
            overlay.style.display = 'none';
        }
    }
}

// Cerrar carrito
function cerrarCarrito() {
    document.getElementById('carrito-modal').style.display = 'none';
}

// ==================== AUTOCOMPLETE CLIENTE ENVIO ====================

let clientSearchTimeoutEnvio = null;

function initClientAutocompleteEnvio() {
    const searchInput = document.getElementById('client-search-envio');
    if (!searchInput) return;

    searchInput.addEventListener('input', function () {
        const query = this.value.trim();

        // Cancelar búsqueda anterior
        if (clientSearchTimeoutEnvio) {
            clearTimeout(clientSearchTimeoutEnvio);
        }

        // Mínimo 3 caracteres
        if (query.length < 3) {
            const suggestions = document.getElementById('client-suggestions-envio');
            suggestions.innerHTML = '';
            suggestions.classList.remove('show');
            return;
        }

        // Debounce de 300ms
        clientSearchTimeoutEnvio = setTimeout(() => {
            searchClientsEnvio(query);
        }, 300);
    });

    // Cerrar sugerencias al hacer clic fuera
    document.addEventListener('click', function (e) {
        const container = document.querySelector('.client-search-container');
        if (container && !container.contains(e.target)) {
            const suggestions = document.getElementById('client-suggestions-envio');
            if (suggestions) suggestions.classList.remove('show');
        }
    });
}

async function searchClientsEnvio(query) {
    const suggestionsContainer = document.getElementById('client-suggestions-envio');
    const empresaId = getEmpresaId();

    // Mostrar loading
    suggestionsContainer.innerHTML = `<div class="client-suggestions-loading">${t('common.searching') || 'Buscando...'}</div>`;
    suggestionsContainer.classList.add('show');

    try {
        const response = await fetch(`${API_URL}/api/clientes/search?empresa=${empresaId}&razon=${encodeURIComponent(query)}`, {
            credentials: 'include'
        });

        if (!response.ok) throw new Error('Error al buscar clientes');

        const clientes = await response.json();

        if (clientes.length === 0) {
            suggestionsContainer.innerHTML = `<div class="client-suggestions-empty">${t('common.noResults') || 'No se encontraron resultados'}</div>`;
        } else {
            suggestionsContainer.innerHTML = clientes.map(c => `
                <div class="client-suggestion" onclick="selectClientEnvio('${c.codigo}', '${c.razon.replace(/'/g, "\\'")}')">
                    <span class="client-suggestion-code">${c.codigo}</span>
                    <span class="client-suggestion-name">${c.razon}</span>
                </div>
            `).join('');
        }
    } catch (error) {
        console.error('Error buscando clientes:', error);
        suggestionsContainer.innerHTML = `<div class="client-suggestions-empty">${t('errors.searchError') || 'Error al buscar'}</div>`;
    }
}

function selectClientEnvio(codigo, razon) {
    // Guardar en input hidden
    document.getElementById('cliente-id-envio').value = codigo;

    // Mostrar tarjeta de cliente seleccionado
    document.getElementById('selected-client-code-envio').textContent = codigo;
    document.getElementById('selected-client-name-envio').textContent = razon;
    document.getElementById('client-selected-envio').classList.add('show');
    document.getElementById('client-selected-envio').style.display = 'flex';

    // Ocultar input de búsqueda y sugerencias
    document.getElementById('client-search-wrapper-envio').style.display = 'none';
    document.getElementById('client-suggestions-envio').classList.remove('show');
    document.getElementById('client-search-envio').value = '';
}

function clearClientSelectionEnvio() {
    // Limpiar input hidden
    document.getElementById('cliente-id-envio').value = '';

    // Ocultar tarjeta de selección
    document.getElementById('client-selected-envio').classList.remove('show');
    document.getElementById('client-selected-envio').style.display = 'none';

    // Mostrar input de búsqueda
    document.getElementById('client-search-wrapper-envio').style.display = 'flex';
    document.getElementById('client-search-envio').focus();
}

// Exponer funciones para onclick en HTML dinámico
window.selectClientEnvio = selectClientEnvio;
window.clearClientSelectionEnvio = clearClientSelectionEnvio;

// ==================== PANEL DE FIRMA ====================

let signatureCanvas = null;
let signatureCtx = null;
let isDrawing = false;
let hasSignature = false;

function togglePanelFirma(show) {
    const panel = document.getElementById('signature-panel');
    if (panel) {
        panel.style.display = show ? 'block' : 'none';
        if (show) {
            initSignatureCanvas();
        }
    }
}

function initSignatureCanvas() {
    signatureCanvas = document.getElementById('signature-canvas');
    if (!signatureCanvas) return;

    signatureCtx = signatureCanvas.getContext('2d');

    // Ajustar tamaño del canvas al contenedor
    const container = signatureCanvas.parentElement;
    signatureCanvas.width = container.offsetWidth - 4; // -4 por bordes
    signatureCanvas.height = 250;

    // Fondo blanco
    signatureCtx.fillStyle = '#ffffff';
    signatureCtx.fillRect(0, 0, signatureCanvas.width, signatureCanvas.height);

    // Configuración del trazo
    signatureCtx.strokeStyle = '#000000';
    signatureCtx.lineWidth = 2;
    signatureCtx.lineCap = 'round';
    signatureCtx.lineJoin = 'round';

    // Eventos de mouse
    signatureCanvas.addEventListener('mousedown', startDrawing);
    signatureCanvas.addEventListener('mousemove', draw);
    signatureCanvas.addEventListener('mouseup', stopDrawing);
    signatureCanvas.addEventListener('mouseout', stopDrawing);

    // Eventos táctiles para móvil
    signatureCanvas.addEventListener('touchstart', handleTouchStart, { passive: false });
    signatureCanvas.addEventListener('touchmove', handleTouchMove, { passive: false });
    signatureCanvas.addEventListener('touchend', stopDrawing);

    hasSignature = false;
}

function startDrawing(e) {
    isDrawing = true;
    const pos = getCanvasPosition(e);
    signatureCtx.beginPath();
    signatureCtx.moveTo(pos.x, pos.y);
}

function draw(e) {
    if (!isDrawing) return;
    const pos = getCanvasPosition(e);
    signatureCtx.lineTo(pos.x, pos.y);
    signatureCtx.stroke();
    hasSignature = true;
}

function stopDrawing() {
    isDrawing = false;
}

function handleTouchStart(e) {
    e.preventDefault();
    const touch = e.touches[0];
    const mouseEvent = new MouseEvent('mousedown', {
        clientX: touch.clientX,
        clientY: touch.clientY
    });
    signatureCanvas.dispatchEvent(mouseEvent);
}

function handleTouchMove(e) {
    e.preventDefault();
    const touch = e.touches[0];
    const mouseEvent = new MouseEvent('mousemove', {
        clientX: touch.clientX,
        clientY: touch.clientY
    });
    signatureCanvas.dispatchEvent(mouseEvent);
}

function getCanvasPosition(e) {
    const rect = signatureCanvas.getBoundingClientRect();
    return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
    };
}

function limpiarFirma() {
    if (!signatureCanvas || !signatureCtx) return;
    signatureCtx.fillStyle = '#ffffff';
    signatureCtx.fillRect(0, 0, signatureCanvas.width, signatureCanvas.height);
    hasSignature = false;
}

function getSignatureData() {
    if (!signatureCanvas || !hasSignature) return null;
    // Retornar como base64 PNG
    return signatureCanvas.toDataURL('image/png');
}

// Exponer funciones de firma
window.togglePanelFirma = togglePanelFirma;
window.limpiarFirma = limpiarFirma;

// Funciones de filtros y ordenación
window.agregarFiltro = agregarFiltro;
window.quitarFiltro = quitarFiltro;
window.limpiarTodosFiltros = limpiarTodosFiltrosColumna;  // Alias para compatibilidad
window.ordenarPorColumna = ordenarPorColumna;

// Funciones de filtros por columna estilo WorkWithPlus
window.mostrarPopupFiltro = mostrarPopupFiltro;
window.cerrarPopupFiltro = cerrarPopupFiltro;
window.aplicarFiltroColumna = aplicarFiltroColumna;
window.limpiarFiltroColumna = limpiarFiltroColumna;
window.quitarFiltroColumna = quitarFiltroColumna;
window.limpiarTodosFiltrosColumna = limpiarTodosFiltrosColumna;

// ==================== EVENT LISTENERS ====================

// Cerrar modal al hacer clic fuera
window.onclick = function (event) {
    const modal = document.getElementById('detail-modal');
    const carritoModal = document.getElementById('carrito-modal');
    if (event.target === modal) {
        cerrarModal();
    }
    if (event.target === carritoModal) {
        cerrarCarrito();
    }
}

// Cargar datos al iniciar
document.addEventListener('DOMContentLoaded', async function () {
    console.log('🚀 Iniciando aplicación...');

    // Cargar logo y favicon de la empresa (usa connection de localStorage si existe)
    await cargarLogoEmpresa();

    // Inicializar sistema de idiomas
    await I18n.init();

    const isAuth = await checkAuth();
    if (isAuth) {
        console.log('✅ Autenticado, cargando datos...');

        // Mostrar carga minimalista en el grid (no modal)
        mostrarCargandoInline();

        // Cargar CSRF token (primero de localStorage, luego del servidor)
        csrfToken = localStorage.getItem('csrf_token');
        await obtenerCsrfToken();

        // Iniciar sistema de notificaciones
        if (typeof Notifications !== 'undefined') {
            Notifications.init();
        }

        await verificarPropuestasHabilitadas();
        await verificarFirmaHabilitada();
        await verificarBusquedaVozHabilitada();
        await verificarMostrarPrecios();
        await verificarColumnasOpcionales();
        await verificarGridConImagenes();
        await cargarConfigPaginacion();
        await cargarConfigWhatsApp();
        await cargarOpcionesFiltros();
        await verificarModoEspejo();
        // Comprobar si hay parámetro de búsqueda en la URL (desde favoritos u otras páginas)
        const urlParams = new URLSearchParams(window.location.search);
        const urlBuscar = urlParams.get('buscar');
        const urlDetalle = urlParams.get('detalle');
        if (urlDetalle) {
            // Buscar por código y abrir detalle automáticamente
            window._buscarDesdeUrl = urlDetalle;
            await buscarPorCodigo(urlDetalle);
            // Abrir modal de detalle del primer resultado encontrado
            if (allStocksData.length > 0) {
                const match = allStocksData.find(s => (s.codigo || '').trim() === urlDetalle.trim()) || allStocksData[0];
                verDetalle(match);
            }
        } else if (urlBuscar) {
            // Buscar por código usando la API de search
            window._buscarDesdeUrl = urlBuscar;
            await buscarPorCodigo(urlBuscar);
        } else {
            // NO cargar datos automáticamente - mostrar estado inicial
            mostrarEstadoInicial();
        }
        // Solo cargar carrito si las propuestas están habilitadas
        if (propuestasHabilitadas) {
            await cargarCarrito();
        }
    } else {
        console.log('❌ No autenticado');
    }
});

// Buscar al presionar Enter en los filtros
document.addEventListener('DOMContentLoaded', function () {
    // Cargar orden y anchos de columnas guardados
    cargarOrdenColumnas();
    cargarAnchoColumnas();

    const inputs = document.querySelectorAll('.filters input');
    inputs.forEach(input => {
        input.addEventListener('keypress', function (e) {
            if (e.key === 'Enter') {
                buscarStocks();
            }
        });
    });

    // Cerrar modal de detalle al hacer clic fuera del contenido
    const detailModal = document.getElementById('detail-modal');
    if (detailModal) {
        detailModal.addEventListener('click', function (e) {
            if (e.target === this) {
                cerrarModal();
            }
        });
    }

    // Cerrar modal de detalle con tecla Escape
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            const detailModal = document.getElementById('detail-modal');
            if (detailModal && detailModal.style.display === 'flex') {
                cerrarModal();
            }
            hideChangePasswordModal();
        }
    });

    // Click fuera del modal de cambio de contrasena para cerrar
    const cpModal = document.getElementById('change-password-modal');
    if (cpModal) {
        cpModal.addEventListener('click', function(e) {
            if (e.target === this) hideChangePasswordModal();
        });
    }
});

// Re-renderizar tabla cuando cambie el idioma
document.addEventListener('languageChanged', function () {
    if (stocksData && stocksData.length > 0) {
        mostrarTabla(stocksData);
    }
});