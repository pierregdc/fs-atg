// Conserve les fins de ligne et les lignes vides, y compris lors d'une application partielle.
const lines = s => s.match(/[^\n]*\n|[^\n]+$/g) || [];
export function changes(before,after) {
  const a=lines(before), b=lines(after);
  let start=0, end=a.length, tail=b.length;
  while(start<end && start<tail && a[start]===b[start]) start++;
  while(end>start && tail>start && a[end-1]===b[tail-1]) {end--;tail--;}
  if(start===end && start===tail) return [];
  const n=end-start,m=tail-start;
  const block=(i,j,x,y)=>({line:i+1,proposedLine:x+1,removed:a.slice(i,j).join(''),added:b.slice(x,y).join('')});
  if(!n || !m || (n+1)*(m+1)>2000000) return [block(start,end,start,tail)];
  const dp=new Uint32Array((n+1)*(m+1)), w=m+1;
  for(let i=n-1;i>=0;i--) for(let j=m-1;j>=0;j--){
    const k=i*w+j;
    dp[k]=a[start+i]===b[start+j]?1+dp[k+w+1]:Math.max(dp[k+1],dp[k+w]);
  }
  let i=0,j=0;
  const result=[];
  while(i<n || j<m) {
    if(i<n && j<m && a[start+i]===b[start+j]) {i++;j++;continue;}
    const p=i,q=j;
    while((i<n || j<m) && !(i<n && j<m && a[start+i]===b[start+j])){
      const k=i*w+j;
      if(j===m || (i<n && dp[k+w]>=dp[k+1])) i++;
      else j++;
    }
    result.push(block(start+p,start+i,start+q,start+j));
  }
  return result.length>150?[block(start,end,start,tail)]:result;
}
export function selectChanges(before,after,indices){
  const blocks=changes(before,after);
  if(!Array.isArray(indices)||!indices.length||indices.some(i=>!Number.isInteger(i)||!blocks[i])) throw Error('Sélection de blocs invalide.');
  const rows=lines(before);
  for(const i of [...new Set(indices)].sort((a,b)=>b-a)){
    const h=blocks[i];
    rows.splice(h.line-1,lines(h.removed).length,h.added);
  }
  return rows.join('');
}
export function compareDocuments(left,right){
  if(!left.ok || !right.ok) throw Error(left.error||right.error||'Extraction incomplète.');
  const locate=(text,line)=>{
    const rows=text.split('\n').slice(0,line);
    return {line,section:rows.reverse().find(s=>/^#{1,6}\s/.test(s))||null};
  };
  return {partial:!!(left.truncated||right.truncated),changes:changes(left.content,right.content).map(h=>({
    before:locate(left.content,h.line),after:locate(right.content,h.proposedLine),removed:h.removed,added:h.added
  }))};
}
