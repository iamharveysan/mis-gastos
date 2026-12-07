(() => {
  const boton=el('analizar-mes');
  if(!boton)return;
  const estado=el('estado-analisis'), resultado=el('resultado-analisis');
  const selector=el('mes-cierre');
  let clienteAnalisis, credencial, peticion;
  const completar=()=>{
    peticion=null;
    boton.disabled=false;
  };
  const cambiar=()=>{
    resultado.replaceChildren();
    estado.textContent='';
  };
  selector.addEventListener('change',cambiar);
  el('salir').addEventListener('click',()=>{
    cambiar();
    credencial=null;
    if(peticion)peticion.cancelada=true;
  });
  async function analizar(actual){
    try {
      const topes=await leer('Presupuestos!A7:B').catch(()=>[]);
      if(actual.cancelada || datosPanel!==actual.datos || selector.value!==actual.mes)return;
      const {total,anterior,cambios,excedidos,previo}=cierreMensual(actual.datos.todos,actual.mes,topes);
      if(!total && !anterior){estado.textContent='No hay gastos registrados en los dos meses comparados.';return;}
      const nombres=[], codigos=new Map();
      const codigo=nombre=>{
        if(!codigos.has(nombre)){nombres.push(nombre);codigos.set(nombre,'C'+nombres.length);}
        return codigos.get(nombre);
      };
      const resumen={
        mes:actual.mes,previo,total,anterior,
        cambios:cambios.map(({categoria,actual,previo})=>({codigo:codigo(categoria),actual,previo})),
        excedidos:excedidos.slice(0,30).map(({categoria,exceso})=>({codigo:codigo(categoria),exceso})),
      };
      estado.textContent='Analizando el cierre…';
      const respuesta=await fetch('https://recibos.iamharveysan.com/mis-gastos-api/analizar.php',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(80000),
        headers:{Authorization:'Bearer '+credencial.token,'Content-Type':'application/json'},
        body:JSON.stringify(resumen),
      });
      const json=await respuesta.json();
      if(actual.cancelada || datosPanel!==actual.datos || selector.value!==actual.mes)return;
      if(!respuesta.ok){
        if(respuesta.status===401)credencial=null;
        throw Error(json.error||'No se pudo generar el análisis.');
      }
      const titulos={balance:'Balance',cambios:'Qué cambió',presupuestos:'Presupuestos'};
      resultado.replaceChildren(...Object.entries(titulos).map(([campo,titulo])=>{
        const parrafo=document.createElement('p'), encabezado=document.createElement('strong');
        encabezado.textContent=titulo+' · ';
        const texto=String(json.analisis[campo]||'').replace(/\[C(\d+)\]/g,(_,n)=>nombres[Number(n)-1]||'Categoría');
        parrafo.append(encabezado,document.createTextNode(texto));
        return parrafo;
      }));
      estado.textContent='Análisis generado para '+actual.mes+'.';
    } catch(error) {
      if(!actual.cancelada && selector.value===actual.mes)estado.textContent=error.name==='TimeoutError'?'El análisis tardó demasiado. Intenta nuevamente.':error.message;
    } finally { completar(); }
  }
  boton.onclick=()=>{
    if(peticion || !datosPanel || !selector.value || !selector.checkValidity())return;
    cambiar();
    if(!window.google?.accounts?.oauth2){estado.textContent='Google sigue cargando. Intenta de nuevo.';return;}
    peticion={datos:datosPanel,mes:selector.value,cancelada:false};
    boton.disabled=true;
    if(credencial && credencial.expira>Date.now()){analizar(peticion);return;}
    estado.textContent='Autorizando con Google…';
    clienteAnalisis ||= google.accounts.oauth2.initTokenClient({
      client_id:config.clientId,scope:'openid email',include_granted_scopes:false,
      callback:respuesta=>{
        if(!peticion)return;
        if(peticion.cancelada){completar();return;}
        if(respuesta.error || !respuesta.access_token){estado.textContent='Google no autorizó el análisis.';completar();return;}
        credencial={token:respuesta.access_token,expira:Date.now()+Number(respuesta.expires_in)*1000};
        analizar(peticion);
      },
      error_callback:()=>{estado.textContent='No se pudo abrir la autorización de Google.';completar();},
    });
    try{clienteAnalisis.requestAccessToken({prompt:''});}
    catch{estado.textContent='No se pudo iniciar la autorización de Google.';completar();}
  };
})();
