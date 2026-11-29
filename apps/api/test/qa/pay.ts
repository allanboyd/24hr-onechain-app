// V3-23: new orders load once the whole pro-forma is paid. Records both as a director.
export async function payPo(c: { req: (m: string, p: string, o?: any) => Promise<any> }, token: string, entityId: string, poId: string) {
  for (const kind of ['proforma', 'advance']) { const r = await c.req('POST', `/pos/${poId}/supplier-money`, { token, headers: { 'x-entity-id': entityId }, body: { kind, amount: 1000 } }); if (r.status >= 300) throw new Error(`${kind}: ${r.status} ${JSON.stringify(r.body)}`); }
}
