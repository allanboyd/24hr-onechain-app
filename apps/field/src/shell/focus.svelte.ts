// Shared pick between the Now screen and the List tab (which trip, which loading point).
// `tool`: a warehouse tool to open on Now (FA-8: the Incoming tab's "Record an expense", "Open goods transfers").
export const focus = $state({ legId: '', loadingPointId: '', tool: '' as '' | 'expense' | 'stock' | 'reexport',
  /** FA-9: the driver's SMS text for the next check-in (set on Now, shown on Me) */ smsHelp: '' });
