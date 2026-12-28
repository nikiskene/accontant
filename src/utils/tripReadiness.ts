export type ReceiptClosingCheck={id:string;source:'trip_expense'|'trip_allowance'|'receipt_inbox';issues:string[]};
export type TripClosingReadiness={ready:boolean;closed:boolean;rows:ReceiptClosingCheck[];trip_issues:string[];checked_at:string};
