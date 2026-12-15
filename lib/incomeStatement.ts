export const resultCategories={
 rent:"Renta",payroll:"Nómina",services:"Servicios",marketing:"Publicidad",depreciation:"Depreciación y amortización",operating_tax:"Impuestos no recuperables de operación",other_operating:"Otros gastos operativos",external_fee:"Comisiones externas no conciliadas",financial_expense:"Intereses y gastos financieros",other_income:"Otros ingresos",income_tax:"Impuesto sobre la renta",sales_tax:"Impuestos indirectos incluidos en ventas",excluded:"No afecta resultados"
} as const;
export type ResultCategory=keyof typeof resultCategories;
export type IncomeStatement={sales_pos:number;sales_tax:number;revenue:number;cost:number;gross:number;operating_expenses:number;manual_bank_fees:number;external_fees:number;inventory_losses:number;cash_shortages:number;cash_overages:number;regularization_cash_offset?:number;operating:number;financial_expenses:number;other_income:number;before_tax:number;income_tax:number;net:number;categories:Partial<Record<ResultCategory,number>>;unclassified_cash:number;unclassified_cash_amount:number;pending_manual_payments:number;estimated:boolean};
// The commercial POS margin and the tax-adjusted management result are
// different metrics. Keep the same labels and source values in UI and CSV.
export const grossProfitLabels={
 commercial:"Utilidad bruta comercial (sin ajuste de impuestos indirectos)",
 adjusted:"Utilidad bruta ajustada por impuestos indirectos",
} as const;
export function grossProfitMetrics(summary:{gross_profit:number},income?:Pick<IncomeStatement,"gross">){
 const available=(n:number|undefined)=>typeof n==="number"&&Number.isFinite(n)?n:null;
 return {
  commercial:{label:grossProfitLabels.commercial,value:available(summary.gross_profit)},
  adjusted:{label:grossProfitLabels.adjusted,value:available(income?.gross)},
 };
}
export function resultAmount(s:string):number|null{
 if(!/^\d+(?:\.\d{1,2})?$/.test(s.trim()))return null;
 const n=Number(s);return Number.isFinite(n)&&n>0&&n<=9999999999.99?n:null;
}
export function statementRows(s:IncomeStatement):{label:string;value:number;total?:boolean}[]{
 return [{label:"Ventas netas POS",value:s.sales_pos},{label:"Impuestos indirectos incluidos en ventas",value:-s.sales_tax},{label:"Ingresos netos ajustados",value:s.revenue,total:true},{label:"Costo neto de ventas",value:-s.cost},{label:grossProfitLabels.adjusted,value:s.gross,total:true},{label:"Gastos operativos registrados",value:-s.operating_expenses},{label:"Comisiones bancarias conciliadas (POS-008)",value:-s.manual_bank_fees},{label:"Comisiones externas",value:-s.external_fees},{label:"Mermas estimadas",value:-s.inventory_losses},{label:"Faltantes de caja",value:-s.cash_shortages},{label:"Sobrantes de caja",value:s.cash_overages},...(s.regularization_cash_offset?[{label:"Reclasificación de sobrantes históricos (AF-03)",value:-s.regularization_cash_offset}]:[]),{label:"Utilidad operativa estimada",value:s.operating,total:true},{label:"Otros ingresos",value:s.other_income},{label:"Gastos financieros",value:-s.financial_expenses},{label:"Resultado antes de impuesto sobre la renta",value:s.before_tax,total:true},{label:"Impuesto sobre la renta registrado",value:-s.income_tax},{label:"Utilidad neta estimada",value:s.net,total:true}];
}
