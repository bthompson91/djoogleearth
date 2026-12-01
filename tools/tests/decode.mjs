function decodeCell(buf){
  const b = new Uint8Array(buf);
  if(b.length < 10 || b[0]!==68 || b[1]!==74 || b[2]!==69 || b[3]!==49) return null;
  let o = 4;
  const uvar = ()=>{ let v=0, m=1; for(;;){ const c=b[o++]; v += (c&0x7F)*m; if(!(c&0x80)) return v; m *= 128; } };
  const zig = ()=>{ const v=uvar(); return (v&1) ? -((v+1)>>1) : (v>>1); };
  const readPts = ()=>{ const n=uvar(), out=new Array(n); let u=0, v=0;
    for(let i=0;i<n;i++){ if(i===0){ u=uvar(); v=uvar(); } else { u+=zig(); v+=zig(); } out[i]=[u,v]; }
    return out; };
  const readRings = ()=>{ const n=uvar(), out=new Array(n); for(let i=0;i<n;i++) out[i]=readPts(); return out; };
  const nB=uvar(), nR=uvar(), nW=uvar(), nRv=uvar(), nP=uvar(), nU=uvar();
  const canon = {buildings:[], roads:[], water:[], rivers:[], parks:[], urban:[]};
  for(let i=0;i<nB;i++) canon.buildings.push({h:uvar()/10, rings:readRings()});
  for(let i=0;i<nR;i++) canon.roads.push({w:uvar()/10, pts:readPts()});
  for(let i=0;i<nW;i++) canon.water.push(readRings());
  for(let i=0;i<nRv;i++) canon.rivers.push({w:uvar()/10, pts:readPts()});
  for(let i=0;i<nP;i++) canon.parks.push(readRings());
  for(let i=0;i<nU;i++) canon.urban.push(readRings());
  return canon;
}
export { decodeCell };
