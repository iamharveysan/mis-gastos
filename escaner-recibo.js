(() => {
  const panel = document.getElementById('escaner-recibo');
  if (!panel) return;
  const camara = document.getElementById('recibo-camara');
  const archivo = document.getElementById('recibo-archivo');
  const escanear = document.getElementById('escanear-recibo');
  const estadoRecibo = document.getElementById('estado-recibo');
  const nombreFoto = document.getElementById('nombre-recibo');
  const destino = 'https://recibos.iamharveysan.com/mis-gastos-api/scan.php';
  let foto, clienteGoogle, credencial, pendiente, version = 0;
  const campos = form.elements;
  const tipos = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const tamanoMaximo = 5 * 1024 * 1024;
  const aviso = texto => { estadoRecibo.textContent = texto; };

  async function prepararImagen(original) {
    if (original.size > 25 * 1024 * 1024) throw Error('La foto es demasiado grande. Toma otra más pequeña.');
    let mapa;
    try {
      mapa = await createImageBitmap(original, { imageOrientation: 'from-image' });
    } catch {
      if (tipos.has(original.type) && original.size <= tamanoMaximo) return original;
      throw Error('Elige una foto JPEG, PNG o WebP.');
    }
    try {
      if (tipos.has(original.type) && original.size <= tamanoMaximo && mapa.width * mapa.height <= 16000000) return original;
      const escala = Math.min(1, 2600 / Math.max(mapa.width, mapa.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(mapa.width * escala));
      canvas.height = Math.max(1, Math.round(mapa.height * escala));
      const contexto = canvas.getContext('2d', { alpha: false });
      if (!contexto) throw Error('No se pudo preparar esta foto.');
      contexto.fillStyle = '#fff';
      contexto.fillRect(0, 0, canvas.width, canvas.height);
      contexto.drawImage(mapa, 0, 0, canvas.width, canvas.height);
      const imagen = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      if (!imagen || imagen.size > tamanoMaximo) throw Error('No se pudo reducir la foto a 5 MB.');
      return imagen;
    } finally {
      mapa.close();
    }
  }

  for (const entrada of [camara, archivo]) {
    entrada.onchange = () => {
      if (!entrada.files.length) return;
      foto = entrada.files[0];
      version++;
      nombreFoto.textContent = foto.name;
      aviso('');
      escanear.disabled = Boolean(pendiente);
    };
  }
  const valores = () => ['monto','fecha','categoria','pago','descripcion'].map(campo => campos[campo].value);
  const restaurar = () => { pendiente = null; escanear.disabled = !foto; };

  async function enviar(solicitud) {
    try {
      const imagen = await prepararImagen(solicitud.foto);
      if (solicitud.version !== version || solicitud.id !== id || !hoy) return;
      const cargaFoto = new FormData();
      cargaFoto.append('recibo', imagen, 'recibo');
      const respuesta = await fetch(destino, {
        method: 'POST',
        body: cargaFoto,
        headers: { Authorization: 'Bearer ' + credencial.access_token },
        redirect: 'error',
        signal: AbortSignal.timeout(80000),
      });
      const resultado = await respuesta.json();
      if (!respuesta.ok) {
        if (respuesta.status === 401) credencial = null;
        throw Error(resultado.error || 'El escáner no está disponible.');
      }
      if (solicitud.version !== version || solicitud.id !== id || !hoy || edicion || pagoPreparado ||
          el('guardar').disabled || JSON.stringify(valores()) !== solicitud.campos) {
        aviso('El formulario cambió durante el escaneo. La foto no modificó el gasto.');
        return;
      }
      const recibo = resultado.recibo;
      const importe = recibo.total_cop;
      campos.monto.value = typeof importe === 'number' && importe > 0 ? importe.toFixed(2) : '';
      campos.fecha.value = typeof recibo.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(recibo.fecha) ? recibo.fecha : '';
      campos.descripcion.value = typeof recibo.comercio === 'string' ? recibo.comercio.slice(0,250) : '';
      campos.pago.value = recibo.medio || '';
      campos.categoria.value = sugerirCategoria(campos.descripcion.value);
      aviso('Revisa el formulario y completa los campos pendientes antes de guardar.');
    } catch (error) {
      aviso(error.name === 'TimeoutError' ? 'El escaneo tardó demasiado. Inténtalo de nuevo.' : error.message);
    } finally {
      restaurar();
    }
  }

  escanear.onclick = () => {
    if (!foto || pendiente) return;
    if (!hoy || edicion || pagoPreparado || el('guardar').disabled || campos.monto.value ||
        campos.categoria.value || campos.pago.value || campos.descripcion.value) {
      aviso('Termina el gasto abierto antes de escanear otro recibo.');
      return;
    }
    if (!window.google?.accounts?.oauth2) {
      aviso('Google sigue cargando. Intenta en unos segundos.');
      return;
    }
    pendiente = { foto, version, id, campos: JSON.stringify(valores()) };
    escanear.disabled = true;
    aviso('Preparando el escaneo…');
    if (credencial && credencial.expira > Date.now()) {
      enviar(pendiente);
      return;
    }
    clienteGoogle ||= google.accounts.oauth2.initTokenClient({
      client_id: config.clientId,
      scope: 'openid email',
      include_granted_scopes: false,
      callback: respuesta => {
        if (!pendiente) return;
        if (respuesta.error || !respuesta.access_token) {
          aviso('Google no autorizó el escáner.');
          restaurar();
          return;
        }
        credencial = { access_token: respuesta.access_token, expira: Date.now() + Number(respuesta.expires_in) * 1000 };
        enviar(pendiente);
      },
      error_callback: () => { aviso('No se pudo abrir la autorización de Google.'); restaurar(); },
    });
    try { clienteGoogle.requestAccessToken({ prompt: '' }); }
    catch { aviso('No se pudo iniciar la autorización de Google.'); restaurar(); }
  };
  el('salir').addEventListener('click', () => {
    credencial = null;
    foto = null;
    version++;
    camara.value = '';
    archivo.value = '';
    nombreFoto.textContent = '';
    escanear.disabled = true;
    aviso('');
  });
})();
