type Props={summary:Record<string,number>;showCosts:boolean;money:(value:number)=>string};

export default function Turnover({summary:s,showCosts,money}:Props){
  const rows:[string,number][]=[
    ["Ventas antes de devoluciones",s.income],
    ["Devoluciones de estos tickets",s.refunds],
    ["Ventas netas",s.net_income],
  ];
  if(showCosts)rows.push(
    ["Costo antes de devoluciones",s.cost],
    ["Costo recuperado",s.returned_cost],
    ["Costo neto",s.net_cost],
    ["Utilidad bruta antes de devoluciones",s.profit_before_returns],
    ["Utilidad bruta neta de devoluciones",s.gross_profit]
  );
  return <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
    <h3 className="text-lg font-bold">Resultado de los tickets del turno</h3>
    <dl className="my-3 space-y-2">{rows.map(([label,value])=>
      <div key={label} className="flex flex-wrap justify-between gap-x-3">
        <dt>{label}</dt><dd className="font-semibold tabular-nums" data-amount-sign={Math.sign(value)}>{value==null?"—":money(value)}</dd>
      </div>)}</dl>
    <p className="text-sm text-slate-600">Incluye devoluciones posteriores de estos tickets. El efectivo esperado solo cambia en la caja que entrega el reembolso. Los reportes por fecha registran la devolución el día que se realiza.</p>
  </section>;
}
