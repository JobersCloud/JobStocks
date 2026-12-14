# ============================================
# sync_facturas_pdf.ps1
# Sincroniza los PDFs de facturas (gestion_documental -> servidor web)
#
# Sustituye al bloque :spdf que iba embebido en los .bat, que subia con
#   scp <fichero> undefasa@192.168.0.50:/home/undefasa/facturas-pdf/
# con la IP escrita a mano. El servidor se movio a la DMZ (192.168.60.50) en
# agosto de 2026 y esa linea se quedo apuntando a la IP vieja: desde entonces
# no se copio ni un PDF. Y como no se miraba el codigo de salida del scp (un
# comando nativo que falla NO lanza excepcion, el try/catch no lo veia), la
# factura se indexaba igual en factura_pdf: la web ofrecia el boton del PDF
# y al abrirlo daba 404 con el visor en blanco.
#
# Ahora:
#   - la direccion del servidor llega por parametro, desde la variable del .bat
#   - se comprueba el acceso SSH antes de empezar; si no hay, no se toca la tabla
#   - se copia al staging local y se sube por lotes desde ahi, para no pasarle
#     a scp rutas con letra de unidad
#   - se reconfirma que el fichero esta en el servidor ANTES de indexar
#   - se reintentan los que estan indexados pero no tienen fichero
# ============================================
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$ServidorOrigen,
    [Parameter(Mandatory=$true)][string]$BdOrigen,
    [Parameter(Mandatory=$true)][string]$UsuarioOrigen,
    [Parameter(Mandatory=$true)][string]$ClaveOrigen,
    [Parameter(Mandatory=$true)][string]$ServidorDestino,
    [Parameter(Mandatory=$true)][string]$UsuarioDestino,
    [Parameter(Mandatory=$true)][string]$ClaveDestino,
    [string]$BdDestino  = 'ApiRestStocks',
    [string]$SshDestino = 'undefasa@192.168.60.50',
    [string]$RutaRemota = '/home/undefasa/facturas-pdf',
    [string]$Staging    = 'C:\TEMP\sync_undefasa\facturas_pdf',
    [string]$Empresa    = '1',
    [int]$TamanoLote    = 200,
    # Vuelve a subir tambien los que ya estan en el servidor (por ejemplo si se
    # sospecha que algun PDF subido esta corrupto). Sin esto solo sube lo que falta.
    [switch]$Forzar,
    [switch]$Silencioso
)

$ErrorActionPreference = 'Stop'

function Log($texto) {
    if (-not $Silencioso) { Write-Host $texto }
}

# --- 1. Acceso SSH al servidor web -------------------------------------
& ssh -o BatchMode=yes -o ConnectTimeout=10 $SshDestino 'true' 2>$null
if ($LASTEXITCODE -ne 0) {
    Log "ERROR: sin acceso SSH a $SshDestino (clave no instalada o host caido). No se copia ningun PDF."
    exit 1
}

# --- 2. Facturas con documento en el ERP -------------------------------
$sqlOrigen = @"
SELECT RTRIM(g.clave) AS clave, RTRIM(g.documento) AS documento
FROM venfac f
INNER JOIN gestion_documental g
    ON RTRIM(g.tabla) = 'venfac_documentacion'
   AND RTRIM(g.clave) = LTRIM(RTRIM(f.empresa)) + '-'
                      + LTRIM(RTRIM(CAST(CONVERT(INT,f.anyo) AS VARCHAR))) + '-'
                      + RTRIM(LTRIM(CAST(CONVERT(NUMERIC,f.factura) AS VARCHAR))) + '-13'
WHERE f.empresa = '$Empresa' AND f.anyo = YEAR(GETDATE())
"@

$facturas = @{}
$co = New-Object System.Data.SqlClient.SqlConnection(
    "Server=$ServidorOrigen;Database=$BdOrigen;User Id=$UsuarioOrigen;Password=$ClaveOrigen;TrustServerCertificate=True;Connection Timeout=30")
$co.Open()
try {
    $cmd = $co.CreateCommand()
    $cmd.CommandText = $sqlOrigen
    $rd = $cmd.ExecuteReader()
    while ($rd.Read()) {
        $clave = $rd['clave'].ToString().Trim()
        $doc   = $rd['documento'].ToString().Trim()
        $p = $clave.Split('-')
        if ($p.Count -ge 4) {
            $key = $p[0] + '-' + $p[1] + '-' + $p[2]
            if (-not $facturas.ContainsKey($key)) {
                $facturas[$key] = @{ empresa = $p[0]; anyo = $p[1]; factura = $p[2]; ruta = $doc }
            }
        }
    }
    $rd.Close()
} finally { $co.Close() }

if ($facturas.Count -eq 0) { Log '[=] sin documentos en el ERP'; exit 0 }

# --- 3. Lo ya indexado en factura_pdf ----------------------------------
$cd = New-Object System.Data.SqlClient.SqlConnection(
    "Server=$ServidorDestino;Database=$BdDestino;User Id=$UsuarioDestino;Password=$ClaveDestino;TrustServerCertificate=True;Connection Timeout=30")
$cd.Open()
try {
    $indexados = @{}
    $cmdEx = $cd.CreateCommand()
    $cmdEx.CommandText = "IF OBJECT_ID('factura_pdf') IS NOT NULL
        SELECT RTRIM(empresa) + '-' + CAST(anyo AS VARCHAR) + '-' + CAST(factura AS VARCHAR), RTRIM(filename)
        FROM factura_pdf"
    $rdEx = $cmdEx.ExecuteReader()
    while ($rdEx.Read()) { $indexados[$rdEx[0].ToString()] = $rdEx[1].ToString() }
    $rdEx.Close()

    # --- 4. Ficheros que ya estan en el servidor ------------------------
    $presentes = New-Object System.Collections.Generic.HashSet[string]
    $lista = & ssh -o BatchMode=yes $SshDestino "ls -1 $RutaRemota" 2>$null
    if ($LASTEXITCODE -eq 0) {
        foreach ($l in $lista) { if ($l) { [void]$presentes.Add($l.Trim()) } }
    }

    # --- 5. Que hay que copiar ------------------------------------------
    if (-not (Test-Path $Staging)) { New-Item -ItemType Directory -Path $Staging -Force | Out-Null }
    Get-ChildItem -Path $Staging -Filter *.pdf -ErrorAction SilentlyContinue | Remove-Item -Force

    $pendientes = @()
    $saltados = 0
    $sinOrigen = 0
    foreach ($k in $facturas.Keys) {
        $f = $facturas[$k]
        $nombre = [System.IO.Path]::GetFileName($f.ruta)
        $nombreTabla = $null
        if ($indexados.ContainsKey($k)) { $nombreTabla = $indexados[$k] }

        if (-not $Forzar -and $nombreTabla -and $presentes.Contains($nombreTabla)) { $saltados++; continue }

        if (-not (Test-Path -LiteralPath $f.ruta)) { $sinOrigen++; continue }

        Copy-Item -LiteralPath $f.ruta -Destination (Join-Path $Staging $nombre) -Force
        $f.nombre = $nombre
        $pendientes += $k
    }

    if ($pendientes.Count -eq 0) {
        Log "[=] $saltados ya estaban, $sinOrigen sin fichero en el ERP"
        exit 0
    }

    # --- 6. Subida por lotes ---------------------------------------------
    Log "     subiendo $($pendientes.Count) PDFs..."
    Push-Location $Staging
    try {
        $nombres = @($pendientes | ForEach-Object { $facturas[$_].nombre } | Select-Object -Unique)
        for ($i = 0; $i -lt $nombres.Count; $i += $TamanoLote) {
            $hasta = [Math]::Min($i + $TamanoLote - 1, $nombres.Count - 1)
            $lote = @($nombres[$i..$hasta])
            & scp -q -o BatchMode=yes @lote "${SshDestino}:$RutaRemota/"
            if ($LASTEXITCODE -ne 0) {
                $numLote = [int]($i / $TamanoLote) + 1
                Log "     AVISO: fallo al subir el lote $numLote"
            }
        }
    } finally { Pop-Location }

    # --- 7. Reconfirmar en el servidor y solo entonces indexar ------------
    $presentes.Clear()
    $lista = & ssh -o BatchMode=yes $SshDestino "ls -1 $RutaRemota" 2>$null
    if ($LASTEXITCODE -eq 0) {
        foreach ($l in $lista) { if ($l) { [void]$presentes.Add($l.Trim()) } }
    }

    $nuevos = 0
    $arreglados = 0
    $errores = 0
    foreach ($k in $pendientes) {
        $f = $facturas[$k]
        if (-not $presentes.Contains($f.nombre)) { $errores++; continue }

        if ($indexados.ContainsKey($k)) {
            # ya estaba indexado: solo faltaba el fichero (o cambio de nombre)
            if ($indexados[$k] -ne $f.nombre) {
                $upd = $cd.CreateCommand()
                $upd.CommandText = "UPDATE factura_pdf SET filename = @n
                                    WHERE RTRIM(empresa) = @e AND anyo = @a AND factura = @f"
                [void]$upd.Parameters.AddWithValue('@n', $f.nombre)
                [void]$upd.Parameters.AddWithValue('@e', $f.empresa)
                [void]$upd.Parameters.AddWithValue('@a', [int]$f.anyo)
                [void]$upd.Parameters.AddWithValue('@f', [int]$f.factura)
                [void]$upd.ExecuteNonQuery()
            }
            $arreglados++
        } else {
            $ins = $cd.CreateCommand()
            $ins.CommandText = 'INSERT INTO factura_pdf (empresa, anyo, factura, filename) VALUES (@e, @a, @f, @n)'
            [void]$ins.Parameters.AddWithValue('@e', $f.empresa)
            [void]$ins.Parameters.AddWithValue('@a', [int]$f.anyo)
            [void]$ins.Parameters.AddWithValue('@f', [int]$f.factura)
            [void]$ins.Parameters.AddWithValue('@n', $f.nombre)
            [void]$ins.ExecuteNonQuery()
            $nuevos++
        }
    }

    Log "$nuevos nuevos, $arreglados recuperados, $saltados ya estaban, $sinOrigen sin fichero en el ERP, $errores errores"
} finally {
    $cd.Close()
    Get-ChildItem -Path $Staging -Filter *.pdf -ErrorAction SilentlyContinue | Remove-Item -Force
}
