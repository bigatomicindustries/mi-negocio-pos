export type CsvValue=string|number|null|undefined;
export function makeCsv(rows:CsvValue[][]) {
  return "\uFEFF"+rows.map(row=>row.map(value=>{
    if(value==null)return '""';
    if(typeof value==="number")return Number.isFinite(value)?String(value):'""';
    const safe=/^[\s\u0000-\u001f]*[=+\-@]/.test(value)||/^[\t\r\n]/.test(value)?"'"+value:value;
    return '"'+safe.replace(/"/g,'""')+'"';
  }).join(",")).join("\r\n")+"\r\n";
}
export function downloadCsv(filename:string,rows:CsvValue[][]) {
  const url=URL.createObjectURL(new Blob([makeCsv(rows)],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");
  a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
