export type InboxTab='eu'|'fzco'|'lost';
export type InboxMonthCount={inbox_tab:InboxTab;inbox_month:string;status:string;item_count:number|string};
export const statusMatches=(status:string,filter:string)=>filter==='all'||(filter==='active'?!['duplicate','ignored'].includes(status):filter==='review'?['needs_review','received','extracting','failed'].includes(status):status===filter);
export function inboxMonths(counts:InboxMonthCount[],tab:InboxTab,filter:string){
 const months=new Map<string,number>();
 for(const row of counts)if(row.inbox_tab===tab&&statusMatches(row.status,filter))months.set(row.inbox_month,(months.get(row.inbox_month)||0)+Number(row.item_count));
 return [...months].map(([key,count])=>({key,count})).sort((a,b)=>a.key==='undated'?1:b.key==='undated'?-1:b.key.localeCompare(a.key));
}
export function monthLabel(month:string){return month==='undated'?'Undated':new Date(`${month}-01T12:00:00Z`).toLocaleDateString(undefined,{month:'short',year:'numeric',timeZone:'UTC'});}
export function monthBounds(month:string){const [year,index]=month.split('-').map(Number);return {from:`${month}-01`,to:`${index===12?year+1:year}-${String(index===12?1:index+1).padStart(2,'0')}-01`};}
