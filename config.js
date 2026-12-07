(() => {
  const key = "mis-gastos.spreadsheetId";
  const supplied = new URLSearchParams(location.hash.slice(1)).get("hoja");
  const valid = supplied && /^[A-Za-z0-9_-]{20,}$/.test(supplied);
  let spreadsheetId = valid ? supplied : "";
  try {
    if (valid) localStorage.setItem(key, spreadsheetId);
    else spreadsheetId = localStorage.getItem(key) || "";
  } catch {
    // El enlace sigue funcionando cuando el navegador bloquea el almacenamiento.
  }
  window.MIS_GASTOS = {
    clientId: "666972148249-5vs39dcpo3esnte0vqlvnlclfa67nv2s.apps.googleusercontent.com",
    spreadsheetId
  };
})();
