const config = window.MIS_GASTOS;
const apiBase = 'https://sheets.googleapis.com/v4/spreadsheets/';
const dia = 86400000, origen = Date.UTC(1899, 11, 30);
let token = '', cliente, expira = 0;
const fechaISO = n => new Date(origen + Math.floor(n) * dia).toISOString().slice(0, 10);
const hoyBogota = () => {
  const parts = new Intl.DateTimeFormat('es-CO', {timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts();
  const values = Object.fromEntries(parts.map(p => [p.type,p.value]));
  return [values.year,values.month,values.day].join('-');
};
async function sheets(path, method='GET', payload){
  if(!token || Date.now() >= expira) throw new Error('Conecta de nuevo tu cuenta de Google.');
  const response = await fetch(apiBase+encodeURIComponent(config.spreadsheetId)+path,{
    method, headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:payload ? JSON.stringify(payload) : undefined
  });
  if(response.status===401) throw new Error('Tu sesión venció. Conecta de nuevo tu cuenta de Google.');
  if(response.status===403) throw new Error('Verifica que tu cuenta pueda editar la hoja y que Google Sheets API esté habilitada.');
  if(!response.ok) throw new Error('Google Sheets no pudo completar la operación ('+response.status+').');
  return response.json();
}
const rango = name => '/values/'+encodeURIComponent(name);
const leer = async name => (await sheets(rango(name)+'?valueRenderOption=UNFORMATTED_VALUE')).values || [];
async function datos(){
  const actual=hoyBogota();
  const [opciones,filas]=await Promise.all([leer('Listas!A2:B'),leer('Gastos!A2:F')]);
  const categorias=opciones.map(f=>String(f[0]||'')).filter(Boolean);
  const pagos=opciones.map(f=>String(f[1]||'')).filter(Boolean);
  const todos=filas.filter(f=>typeof f[0]==='number' && Number(f[1])>0)
    .map(f=>({fecha:fechaISO(f[0]),monto:Number(f[1]),categoria:f[2]||'',pago:f[3]||'',descripcion:f[4]||'',id:f[5]||''}))
  return {hoy:actual,categorias,pagos,todos};
}
function resumenMensual(gastos,hoy,topes){
  const [anio,mes,diaActual]=hoy.split('-').map(Number);
  const mesActual=hoy.slice(0,7);
  const corteAnterior=new Date(Date.UTC(anio,mes-2,1));
  const mesAnterior=corteAnterior.toISOString().slice(0,7);
  const ultimoDiaAnterior=new Date(Date.UTC(anio,mes-1,0)).getUTCDate();
  const anteriorHasta=mesAnterior+'-'+String(Math.min(diaActual,ultimoDiaAnterior)).padStart(2,'0');
  const porCategoria=new Map();
  let total=0, anterior=0;
  for(const gasto of gastos){
    if(gasto.fecha.startsWith(mesActual) && gasto.fecha<=hoy){
      total+=gasto.monto;
      porCategoria.set(gasto.categoria,(porCategoria.get(gasto.categoria)||0)+gasto.monto);
    }
    if(gasto.fecha.startsWith(mesAnterior) && gasto.fecha<=anteriorHasta) anterior+=gasto.monto;
  }
  const presupuestos=topes.filter(([categoria,tope])=>categoria && Number.isFinite(tope) && tope>0)
    .map(([categoria,tope])=>({categoria,tope,gastado:porCategoria.get(categoria)||0}));
  return {total,anterior,anteriorHasta,presupuestos};
}
async function guardar(g){
  const monto=Number(g.monto), fecha=(Date.parse(g.fecha+'T00:00:00Z')-origen)/dia;
  if(!Number.isFinite(monto)||monto<=0||!Number.isFinite(fecha)||fechaISO(fecha)!==g.fecha)
    throw new Error('Revisa el monto y la fecha.');
  const filas=await leer('Gastos!F2:F');
  const indice=filas.findIndex(f=>f[0]===g.id);
  if(g.edicion && indice<0) throw new Error('Este gasto ya no está disponible.');
  if(!g.edicion && indice>=0) return;
  const values=[[fecha,monto,g.categoria,g.pago,g.descripcion.trim().slice(0,250),g.id]];
  if(indice>=0){
    const fila=indice+2;
    await sheets(rango('Gastos!A'+fila+':F'+fila)+'?valueInputOption=RAW','PUT',{values});
    return;
  }
  const meta=await sheets('?fields=sheets(properties(sheetId,title))');
  const sheetId=meta.sheets.find(s=>s.properties.title==='Gastos').properties.sheetId;
  const cells=values[0].map(value=>({userEnteredValue:typeof value==='number'
    ? {numberValue:value} : {stringValue:value}}));
  cells[0].userEnteredFormat={numberFormat:{type:'DATE',pattern:'dd/mm/yyyy'}};
  cells[1].userEnteredFormat={numberFormat:{type:'NUMBER',pattern:'#,##0.00'}};
  await sheets(':batchUpdate','POST',{requests:[{appendCells:{
    sheetId,rows:[{values:cells}],fields:'userEnteredValue,userEnteredFormat.numberFormat'
  }}]});
}

const el=id=>document.getElementById(id), form=el('form'), moneda=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP'});
let hoy='', id='', edicion=false, pagoPreparado=false, carga=0;

let vistaActual='inicio';
const pantallas=[...document.querySelectorAll('[data-pantalla]')];
const botonesNavegacion=[...document.querySelectorAll('.navegacion button')];
function mostrarVista(nombre,{desplazar=true}={}){
  const destino=el('vista-'+nombre);
  if(!destino)return;
  vistaActual=nombre;
  const requiereCuenta=nombre!=='inicio' && !hoy;
  for(const panel of pantallas)panel.hidden=panel!==destino || requiereCuenta;
  el('aviso-conexion').hidden=!requiereCuenta;
  const activa=nombre==='cierre'?'historial':nombre;
  for(const boton of botonesNavegacion){
    if(boton.dataset.ir===activa)boton.setAttribute('aria-current','page');
    else boton.removeAttribute('aria-current');
  }
  if(desplazar)window.scrollTo(0,0);
}
for(const boton of document.querySelectorAll('[data-ir]')){
  boton.addEventListener('click',()=>mostrarVista(boton.dataset.ir));
}

const normalizarFrase = texto => texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();

const palabrasComunes=new Set(['con','para','por','del','una','unos','las','los','cop','pesos','mil','pago','compra','efectivo','debito','credito','transferencia']);
function palabrasDescripcion(texto){
  return new Set(normalizarFrase(String(texto)).split(/[^a-z]+/)
    .filter(palabra=>palabra.length>=3 && !palabrasComunes.has(palabra)));
}
function entrenarCategorias(gastos,categorias){
  const activas=new Set(categorias), frecuencias=new Map();
  for(const {descripcion,categoria} of gastos){
    if(!activas.has(categoria))continue;
    for(const palabra of palabrasDescripcion(descripcion)){
      const porCategoria=frecuencias.get(palabra)||new Map();
      porCategoria.set(categoria,(porCategoria.get(categoria)||0)+1);
      frecuencias.set(palabra,porCategoria);
    }
  }
  const indicios=new Map();
  for(const [palabra,conteos] of frecuencias){
    const orden=[...conteos].sort((a,b)=>b[1]-a[1]);
    const [categoria,casos]=orden[0];
    const total=orden.reduce((suma,[,cantidad])=>suma+cantidad,0);
    if(casos>=2 && casos/total>=0.8)indicios.set(palabra,categoria);
  }
  return descripcion=>{
    const votos=new Set([...palabrasDescripcion(descripcion)].map(p=>indicios.get(p)).filter(Boolean));
    return votos.size===1?[...votos][0]:'';
  };
}
let sugerirCategoria=()=>'';
function filtrarGastos(filas,{mes,categoria,busqueda}){
  const consulta=normalizarFrase(busqueda);
  const palabras=consulta.split(/\s+/).filter(Boolean);
  const montoTexto=consulta.replace(/(?:cop|pesos|\$)/g,'').trim();
  const formatoMiles=/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(montoTexto);
  const montoBuscado=formatoMiles?Number(montoTexto.replace(/\./g,'').replace(',','.'))
    :/^\d+([.,]\d{1,2})?$/.test(montoTexto)?Number(montoTexto.replace(',','.')):NaN;
  return filas.filter(g=>{
    if((mes && !g.fecha.startsWith(mes)) || (categoria && g.categoria!==categoria))return false;
    if(!consulta)return true;
    if(Number.isFinite(montoBuscado))return Math.round(g.monto*100)===Math.round(montoBuscado*100);
    const texto=normalizarFrase([g.descripcion,g.categoria,g.pago,g.fecha,String(g.monto),moneda.format(g.monto)].join(' '));
    return palabras.every(p=>texto.includes(p));
  }).sort((a,b)=>b.fecha.localeCompare(a.fecha));
}

const aliasCategorias = {
  'domicilios':['domicilio','delivery'],
  'mercado casa':['mercado','supermercado'],
  'transporte publico':['bus','transmilenio','metro'],
  'servicios publicos':['servicios','factura de luz','factura de agua','factura de gas'],
  'administraciones':['administracion'],
  'comida calle':['comida fuera','comida en la calle'],
  'regalos mios':['regalo','regalos'],
  'suscripciones':['suscripcion'],
  'michis':['michi','gato','gatos']
};
const aliasPagos = {
  'efectivo':['contado'],
  'debito':['tarjeta debito','tarjeta de debito'],
  'credito':['tarjeta credito','tarjeta de credito'],
  'transferencia':['transferi','nequi','daviplata']
};
function reconocerOpcion(texto,opciones,aliases){
  const palabras=' '+texto.replace(/[^a-z0-9]+/g,' ').trim()+' ';
  const coincidencias=opciones.map(opcion=>{
    const normal=normalizarFrase(opcion);
    const frases=[normal,...(aliases[normal]||[])];
    const longitud=Math.max(0,...frases.filter(f=>palabras.includes(' '+f+' ')).map(f=>f.length));
    return {opcion,longitud};
  }).filter(x=>x.longitud>0).sort((a,b)=>b.longitud-a.longitud);
  return coincidencias.length===1 ? coincidencias[0].opcion : '';
}
function interpretarGasto(frase,categorias,pagos){
  const texto=normalizarFrase(frase);
  const cantidades=[...texto.matchAll(/(?<![\w.,])(-?\d+(?:[.,]\d+)*)(?:\s*(mil\b|k\b))?(?![\w.,])/g)];
  if(cantidades.length!==1) return {error:'Escribe un solo monto. Ejemplo: Uber 25 mil con débito.'};
  const [,numero,sufijo]=cantidades[0];
  const miles=/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(numero);
  if(!miles && !/^\d+([.,]\d{1,2})?$/.test(numero))return {error:'Revisa el monto. Usa, por ejemplo, 25.000 o 25 mil.'};
  const valor=Number((miles?numero.replace(/\./g,''):numero).replace(',','.'))*(sufijo?1000:1);
  const centavos=Math.round(valor*100);
  if(valor<=0 || !Number.isSafeInteger(centavos)) return {error:'Ingresa un monto válido mayor que cero.'};
  return {monto:centavos/100,categoria:reconocerOpcion(texto,categorias,aliasCategorias),pago:reconocerOpcion(texto,pagos,aliasPagos)};
}
function opciones(select, items, inicio){
  const previa=select.value;
  select.replaceChildren(new Option(inicio,''),...items.map(x=>new Option(x,x)));
  if(items.includes(previa)) select.value=previa;
}
const registroRapido=el('registro-rapido');
function estadoRegistroRapido(){
  el('sugerir-categoria').disabled=edicion || pagoPreparado || el('guardar').disabled;
  if(!registroRapido)return;
  for(const campo of registroRapido.elements) campo.disabled=edicion || pagoPreparado || el('guardar').disabled;
}
if(registroRapido) registroRapido.onsubmit=event=>{
  event.preventDefault();
  if(edicion || pagoPreparado || el('guardar').disabled)return;
  const campos=form.elements;
  const opcionesVigentes=campo=>Array.from(campo.options,opcion=>opcion.value).filter(Boolean);
  const gasto=interpretarGasto(el('frase-gasto').value,opcionesVigentes(campos.categoria),opcionesVigentes(campos.pago));
  const estado=el('estado-rapido');
  if(gasto.error){estado.textContent=gasto.error;return;}
  campos.monto.value=gasto.monto;
  campos.categoria.value=gasto.categoria||sugerirCategoria(el('frase-gasto').value);
  gasto.categoria=campos.categoria.value;
  campos.pago.value=gasto.pago;
  const faltan=[!gasto.categoria?'la categoría':'',!gasto.pago?'el medio de pago':''].filter(Boolean);
  estado.textContent=faltan.length?'Monto preparado. Elige '+faltan.join(' y ')+' y revisa antes de guardar.'
    :'Formulario preparado. Revisa los datos antes de guardar.';
  (!gasto.categoria?campos.categoria:!gasto.pago?campos.pago:campos.monto).focus();
};
function reset(){
  el('estado-modelo').textContent='';
  form.reset(); form.elements.fecha.value=hoy;
  id=crypto.randomUUID();edicion=false;pagoPreparado=false;el('titulo').textContent='Nuevo gasto';el('cancelar').hidden=true;
  if(registroRapido){registroRapido.reset();el('estado-rapido').textContent='';}
  estadoRegistroRapido();
}
let consultaResumen=0, datosPanel=null;
const mesAnteriorA=mes=>{
  const [anio,numero]=mes.split('-').map(Number);
  return new Date(Date.UTC(anio,numero-2,1)).toISOString().slice(0,7);
};
function fechaVisible(texto){
  return new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(texto+'T00:00:00Z'));
}
async function actualizarResumen(data){
  if(!el('mi-mes'))return;
  const consulta=++consultaResumen;
  const estadoResumen=el('estado-resumen');
  el('mi-mes').hidden=false;
  let topes=[];
  let errorPresupuesto=false;
  try { topes=await leer('Presupuestos!A7:B'); }
  catch { errorPresupuesto=true; }
  if(consulta!==consultaResumen || !token)return;
  mostrarCierre(data,topes,errorPresupuesto);
  const resumen=resumenMensual(data.todos,data.hoy,topes);
  el('mes-corte').textContent='Al '+fechaVisible(data.hoy);
  el('mes-total').textContent=moneda.format(resumen.total);
  el('mes-anterior').textContent=moneda.format(resumen.anterior)+' al '+fechaVisible(resumen.anteriorHasta);
  const diferencia=resumen.total-resumen.anterior;
  const signo=diferencia>0?'+':'';
  const porcentajeAnterior=resumen.anterior>0
    ? ' ('+signo+porcentaje.format(diferencia/resumen.anterior)+')' : '';
  el('mes-diferencia').textContent=signo+moneda.format(diferencia)+porcentajeAnterior;
  const tarjetas=resumen.presupuestos.map(({categoria,tope,gastado})=>{
    const tarjeta=el('plantilla-presupuesto').content.firstElementChild.cloneNode(true);
    const usado=gastado/tope;
    tarjeta.dataset.estado=usado>1?'excedido':usado>=0.8?'cerca':'normal';
    tarjeta.querySelector('strong').textContent=categoria;
    tarjeta.querySelector('.presupuesto-porcentaje').textContent=porcentaje.format(usado);
    const barra=tarjeta.querySelector('progress');
    barra.value=Math.min(usado,1);
    barra.setAttribute('aria-label','Presupuesto usado en '+categoria);
    tarjeta.querySelector('.presupuesto-gastado').textContent=moneda.format(gastado)+' de '+moneda.format(tope);
    tarjeta.querySelector('.presupuesto-disponible').textContent=usado>1
      ? 'Excedido por '+moneda.format(gastado-tope)
      : usado===1?'Tope alcanzado':(usado>=0.8?'Cerca del tope · ':'')+'Disponible '+moneda.format(tope-gastado);
    return tarjeta;
  });
  el('lista-presupuestos').replaceChildren(...tarjetas);
  estadoResumen.textContent=errorPresupuesto?'No se pudieron cargar los topes desde Google Sheets.'
    :tarjetas.length?'':'Agrega tus topes en la pestaña Presupuestos de Google Sheets.';
}

function cierreMensual(gastos,mes,topes){
  const previo=mesAnteriorA(mes), acumulados=new Map();
  let total=0, anterior=0;
  for(const {fecha,monto,categoria} of gastos){
    const periodo=fecha.slice(0,7);
    if(periodo!==mes && periodo!==previo)continue;
    const nombre=categoria||'Sin categoría';
    const grupo=acumulados.get(nombre)||{categoria:nombre,actual:0,previo:0};
    if(periodo===mes){grupo.actual+=monto;total+=monto;}
    else {grupo.previo+=monto;anterior+=monto;}
    acumulados.set(nombre,grupo);
  }
  const cambios=[...acumulados.values()].map(g=>({...g,diferencia:g.actual-g.previo}))
    .filter(g=>g.diferencia!==0).sort((a,b)=>Math.abs(b.diferencia)-Math.abs(a.diferencia)).slice(0,3);
  const excedidos=topes.filter(([categoria,tope])=>categoria && Number.isFinite(tope) && tope>0)
    .map(([categoria,tope])=>({categoria,exceso:(acumulados.get(categoria)?.actual||0)-tope}))
    .filter(g=>g.exceso>0).sort((a,b)=>b.exceso-a.exceso);
  return {total,anterior,cambios,excedidos,previo};
}
function mostrarCierre(data,topes,errorPresupuesto){
  const panel=el('panel-cierre');
  if(!panel)return;
  const selector=el('mes-cierre');
  selector.max=mesAnteriorA(data.hoy.slice(0,7));
  if(!selector.value)selector.value=selector.max;
  const render=()=>{
    if(!selector.value || !selector.checkValidity())return;
    const {total,anterior,cambios,excedidos,previo}=cierreMensual(data.todos,selector.value,topes);
    const mesPrevio=new Intl.DateTimeFormat('es-CO',{month:'long',year:'numeric',timeZone:'UTC'})
      .format(new Date(previo+'-01T00:00:00Z'));
    el('cierre-total').textContent=moneda.format(total);
    el('cierre-previo').textContent=moneda.format(anterior)+' en '+mesPrevio;
    const delta=total-anterior;
    const conSigno=monto=>(monto>0?'+':'')+moneda.format(monto);
    el('cierre-diferencia').textContent=conSigno(delta);
    const lista=(id,items,vacio)=>{
      const filas=(items.length?items:[vacio]).map(texto=>{
        const li=document.createElement('li');
        li.textContent=texto;
        return li;
      });
      el(id).replaceChildren(...filas);
    };
    lista('cierre-cambios',cambios.map(g=>g.categoria+' · '+conSigno(g.diferencia)),
      'Sin cambios registrados entre los dos meses.');
    lista('cierre-topes',excedidos.map(g=>g.categoria+' · '+moneda.format(g.exceso)+' por encima del tope'),
      errorPresupuesto?'No se pudieron cargar los topes.':!topes.length?'No hay topes configurados.':'Ninguna categoría superó su tope vigente.');
  };
  selector.onchange=render;
  render();
  panel.hidden=false;
}

const porcentaje=new Intl.NumberFormat('es-CO',{style:'percent',maximumFractionDigits:1});

function calendarioPagos(filas,periodo){
  const [anio,mes]=periodo.split('-').map(Number);
  const ultimoDia=new Date(Date.UTC(anio,mes,0)).getUTCDate();
  return filas.filter(([clave,nombre,categoria,dia,intervalo])=>
    clave && nombre && categoria && Number.isInteger(dia) && dia>=1 && dia<=31 && [1,2].includes(intervalo))
    .map(([clave,nombre,categoria,dia,intervalo,base])=>({
      clave,nombre,categoria,
      sinBase:intervalo===2 && !(Number.isInteger(base) && base>=1 && base<=12),
      toca:intervalo===1 || (mes-base+12)%2===0,
      vence:periodo+'-'+String(Math.min(dia,ultimoDia)).padStart(2,'0')
    })).filter(p=>p.sinBase||p.toca).sort((a,b)=>Number(a.sinBase)-Number(b.sinBase)||a.vence.localeCompare(b.vence));
}
async function idPagoRecurrente(clave,mes){
  const entrada=new TextEncoder().encode('mis-gastos:pago:'+clave+':'+mes);
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',entrada));
  const hex=Array.from(bytes.slice(0,16),x=>x.toString(16).padStart(2,'0')).join('');
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-4'+hex.slice(13,16)+'-a'+hex.slice(17,20)+'-'+hex.slice(20,32);
}
let consultaPagos=0;
async function actualizarPagos(data){
  const panel=el('panel-pagos');
  if(!panel)return;
  const consulta=++consultaPagos;
  const estado=el('estado-pagos'), lista=el('lista-pagos'), selector=el('periodo-pagos');
  selector.max=data.hoy.slice(0,7);
  if(!selector.value)selector.value=selector.max;
  const periodo=selector.value;
  selector.onchange=()=>actualizarPagos(datosPanel);
  panel.hidden=false;
  estado.textContent='Cargando pagos…';
  lista.replaceChildren();
  try{
    const filas=await leer("'Pagos recurrentes'!A2:F");
    const calcularPagos=mes=>Promise.all(calendarioPagos(filas,mes).map(async pago=>({
      ...pago,id:await idPagoRecurrente(pago.clave,mes)
    })));
    const mesActual=data.hoy.slice(0,7);
    const actuales=calcularPagos(mesActual);
    const [pagos,pagosActuales]=await Promise.all([periodo===mesActual?actuales:calcularPagos(periodo),actuales]);
    if(consulta!==consultaPagos || !token)return;
    const registrados=new Set(data.todos.map(gasto=>gasto.id));
    const siguiente=pago=>!pago.sinBase && !registrados.has(pago.id);
    const proximo=pagosActuales.find(pago=>siguiente(pago) && pago.vence>=data.hoy) || pagosActuales.find(siguiente);
    if(el('siguiente-pago')){
      el('siguiente-pago').hidden=!proximo;
      if(proximo)el('detalle-siguiente-pago').textContent=proximo.nombre+' · '+fechaVisible(proximo.vence)+(proximo.vence<data.hoy?' · Vencido':'');
    }
    estado.textContent=pagos.length?'':'No hay pagos programados para este mes.';
    lista.replaceChildren(...pagos.map(pago=>{
      const renglon=document.createElement('li'), detalle=document.createElement('p');
      const nombre=document.createElement('strong'), aviso=document.createElement('small');
      const pagado=registrados.has(pago.id);
      nombre.textContent=pago.nombre;
      aviso.textContent=pago.sinBase?'Pendiente de definir el mes del próximo pago'
        :fechaVisible(pago.vence)+' · '+(pagado?'Registrado':pago.vence<data.hoy?'Vencido':pago.vence===data.hoy?'Vence hoy':'Pendiente');
      detalle.append(nombre,aviso);
      renglon.append(detalle);
      if(!pago.sinBase&&!pagado){
        const botonPago=document.createElement('button');
        botonPago.type='button';
        botonPago.className='sec';
        botonPago.textContent='Preparar pago';
        botonPago.setAttribute('aria-label','Preparar pago de '+pago.nombre);
        botonPago.onclick=()=>{
          const campos=form.elements;
          if(edicion||pagoPreparado||el('guardar').disabled||campos.monto.value||campos.descripcion.value||campos.categoria.value||campos.pago.value){
            estado.textContent='Termina el gasto que tienes abierto antes de preparar este pago.';
            return;
          }
          reset();
          id=pago.id;
          form.elements.fecha.value=hoyBogota();
          form.elements.categoria.value=pago.categoria;
          form.elements.descripcion.value=pago.nombre;
          pagoPreparado=true;
          estadoRegistroRapido();
          el('titulo').textContent='Registrar pago de '+pago.nombre;
          el('cancelar').hidden=false;
          el('mensaje').textContent='Completa el monto y el medio de pago.';
          mostrarVista('registrar');
          form.elements.monto.focus();
        };
        renglon.append(botonPago);
      }
      return renglon;
    }));
  }catch{
    if(consulta===consultaPagos && token){
      estado.textContent='No se pudieron cargar los pagos programados.';
      if(el('siguiente-pago'))el('siguiente-pago').hidden=true;
    }
  }
}


const tamanoPagina=30;
let limiteHistorial=tamanoPagina;
function mostrarHistorial(){
  if(!datosPanel)return;
  const gastos=filtrarGastos(datosPanel.todos,{
    mes:el('todos-meses').checked?'':el('mes').value,
    categoria:el('filtro').value,
    busqueda:el('buscar-gastos').value
  });
  el('historial').textContent=gastos.length?'Mostrando '+Math.min(gastos.length,limiteHistorial)+' de '+gastos.length+' gastos.'
    :'No hay gastos para estos filtros.';
  el('mas-gastos').hidden=gastos.length<=limiteHistorial;
  el('gastos').replaceChildren(...gastos.slice(0,limiteHistorial).map(g=>{
      const li=document.createElement('li'), p=document.createElement('p'), strong=document.createElement('strong'), small=document.createElement('small');
      strong.textContent=g.categoria+' · '+moneda.format(g.monto);
      small.textContent=g.fecha+' · '+g.pago+(g.descripcion?' · '+g.descripcion:'');
      p.append(strong,small);li.append(p);
      if(g.id){const edit=document.createElement('button');edit.className='sec';edit.textContent='Editar';
        edit.onclick=()=>{if(el('guardar').disabled||pagoPreparado)return;for(const k of ['fecha','monto','categoria','pago','descripcion'])form.elements[k].value=g[k];id=g.id;edicion=true;el('titulo').textContent='Editar gasto';el('cancelar').hidden=false;estadoRegistroRapido();mostrarVista('registrar');form.elements.monto.focus();};li.append(edit);}
      return li;
    }));

}
function cambiarFiltroHistorial(){
  limiteHistorial=tamanoPagina;
  el('mes').disabled=el('todos-meses').checked;
  mostrarHistorial();
}
el('buscar-gastos').oninput=cambiarFiltroHistorial;
el('todos-meses').onchange=cambiarFiltroHistorial;
el('mas-gastos').onclick=()=>{
  limiteHistorial+=tamanoPagina;
  mostrarHistorial();
};
el('sugerir-categoria').onclick=()=>{
  if(!hoy || edicion || pagoPreparado || el('guardar').disabled)return;
  const categoria=sugerirCategoria(form.elements.descripcion.value);
  if(!categoria){
    el('estado-modelo').textContent='Todavía no hay ejemplos suficientes para sugerir una categoría con esta descripción.';
    return;
  }
  form.elements.categoria.value=categoria;
  el('estado-modelo').textContent='Sugerencia: '+categoria+'. Puedes cambiarla antes de guardar.';
};
function cargar(){
  const turno=++carga;
  el('historial').textContent='Cargando gastos…';
  datos().then(data=>{
    if(turno!==carga)return;
    opciones(form.elements.categoria,data.categorias,'Elige una categoría');
    opciones(form.elements.pago,data.pagos,'Elige un medio');
    opciones(el('filtro'),data.categorias,'Todas');
    if(!hoy){hoy=data.hoy;reset();el('guardar').disabled=false;estadoRegistroRapido();mostrarVista(vistaActual,{desplazar:false});}
    if(!el('mes').value)el('mes').value=data.hoy.slice(0,7);
    datosPanel=data;
    sugerirCategoria=entrenarCategorias(data.todos,data.categorias);
    actualizarResumen(data);
    actualizarPagos(data);
    mostrarHistorial();
  }).catch(e=>{if(turno===carga)el('historial').textContent=e.message;});
}
form.onsubmit=e=>{
  e.preventDefault();if(el('guardar').disabled)return;
  const payload={...Object.fromEntries(new FormData(form)),id,edicion};
  el('guardar').disabled=true;el('cancelar').disabled=true;estadoRegistroRapido();el('mensaje').textContent='Guardando…';
  const terminar=()=>{el('guardar').disabled=false;el('cancelar').disabled=false;estadoRegistroRapido();};
  guardar(payload)
  .then(()=>{terminar();reset();el('mensaje').textContent='Gasto guardado.';cargar();}).catch(e=>{terminar();el('mensaje').textContent=e.message;});
};
el('cancelar').onclick=()=>{reset();el('mensaje').textContent='';};el('mes').onchange=cambiarFiltroHistorial;el('filtro').onchange=cambiarFiltroHistorial;

const boton=el('conectar'), estado=el('conexion');
function mostrarTablero(){
  const tablero=el('tablero');
  tablero.href='https://docs.google.com/spreadsheets/d/'+encodeURIComponent(config.spreadsheetId)+'/edit';
  tablero.hidden=false;
}
if(config.spreadsheetId) mostrarTablero();
boton.disabled=!config.clientId;
if(!config.clientId) estado.textContent='Recarga la página para actualizar la configuración de Google.';
boton.onclick=()=>{
  if(!config.spreadsheetId){
    const enlace=window.prompt('Pega el enlace de tu hoja Mis Gastos en Google Sheets.');
    if(enlace===null) return;
    const texto=enlace.trim();
    const id=texto.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})(?:[/?#]|$)/)?.[1]
      || texto.match(/^[A-Za-z0-9_-]{20,}$/)?.[0];
    if(!id){estado.textContent='Pega el enlace completo de la hoja de Google Sheets.';return;}
    config.spreadsheetId=id;
    try { localStorage.setItem('mis-gastos.spreadsheetId',id); } catch {}
    mostrarTablero();
    estado.textContent='Hoja guardada. Pulsa Conectar con Google para continuar.';
    return;
  }
  if(!window.google?.accounts?.oauth2){
    estado.textContent='Google todavía está cargando. Vuelve a intentarlo.';
    return;
  }
  cliente ||= google.accounts.oauth2.initTokenClient({
    client_id:config.clientId,
    scope:'https://www.googleapis.com/auth/spreadsheets',
    callback:response=>{
      if(response.error){estado.textContent='Google no autorizó la conexión.';return;}
      token=response.access_token;
      expira=Date.now()+Number(response.expires_in)*1000;
      estado.textContent='Cuenta conectada.';
      boton.textContent='Reconectar';
      el('salir').hidden=false;
      cargar();
    },
    error_callback:()=>{estado.textContent='La ventana de Google se cerró o no se pudo abrir. Si estás en el navegador de otra app, abre Mis Gastos en Chrome o Safari.';}
  });
  cliente.requestAccessToken();
};
el('salir').onclick=()=>{
  if(token) google.accounts.oauth2.revoke(token,()=>{});
  token='';expira=0;hoy='';carga++;consultaResumen++;consultaPagos++;
  datosPanel=null;
  sugerirCategoria=()=>'';
  el('sugerir-categoria').disabled=true;
  el('estado-modelo').textContent='';
  el('buscar-gastos').value='';
  el('mas-gastos').hidden=true;
  el('todos-meses').checked=false;
  el('mes').disabled=false;
  if(el('siguiente-pago'))el('siguiente-pago').hidden=true;
  mostrarVista('inicio');
  if(el('panel-cierre')){el('panel-cierre').hidden=true;el('mes-cierre').onchange=null;}
  if(el('panel-pagos')){el('panel-pagos').hidden=true;el('lista-pagos').replaceChildren();}
  if(el('mi-mes')){
    el('mi-mes').hidden=true;
    el('lista-presupuestos').replaceChildren();
  }
  form.reset();el('guardar').disabled=true;el('salir').hidden=true;
  if(registroRapido){registroRapido.reset();el('estado-rapido').textContent='';}
  estadoRegistroRapido();
  el('gastos').replaceChildren();el('historial').textContent='';
  el('mensaje').textContent='';
  estado.textContent='Sesión cerrada.';boton.textContent='Conectar con Google';
};



const instalar=el('instalar-app'), ayudaInstalar=el('ayuda-instalar');
if(instalar && ayudaInstalar && !matchMedia('(display-mode: standalone)').matches && !navigator.standalone){
  let invitacion;
  instalar.hidden=false;
  window.addEventListener('beforeinstallprompt',evento=>{
    evento.preventDefault();
    invitacion=evento;
  });
  window.addEventListener('appinstalled',()=>{
    instalar.hidden=true;
    ayudaInstalar.textContent='';
  });
  instalar.onclick=async()=>{
    if(invitacion){
      const solicitud=invitacion;
      invitacion=null;
      try{await solicitud.prompt();return;}catch{}
    }
    ayudaInstalar.textContent=/iPhone|iPad|iPod/.test(navigator.userAgent)
      ? 'En Safari, toca Compartir y luego Añadir a pantalla de inicio.'
      : 'Abre el menú del navegador y elige Instalar aplicación o Añadir a pantalla de inicio.';
  };
}
