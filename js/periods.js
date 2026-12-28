import { CARDS, MONTHS, MONTHS_FULL } from './cards.js';
import { state, CY, CM, CD } from './state.js';
import { periodsBetween } from './wallet-model.js';
import { isUsed, getCardFeeMonth, getCardFeeDay, isGloballySnoozed, bName, getPartialUsed, isUnlocked } from './storage.js';

// ── Period helpers ────────────────────────────────────────────────────────
export function getCardYearStart(c,forYear){
  const fm=getCardFeeMonth(c), fd=getCardFeeDay(c);
  const yr=forYear||state.selectedYear;
  if(yr<CY) return {year:yr,month:fm};
  const pastAnniversary=CM>fm||(CM===fm&&CD>=fd);
  return pastAnniversary?{year:CY,month:fm}:{year:CY-1,month:fm};
}
export function getCardYearMonths(c){ const {year,month:fm}=getCardYearStart(c); return Array.from({length:12},(_,i)=>({m:(fm+i)%12,y:year+Math.floor((fm+i)/12)})); }
export function isCalFuture(m,y){ return y>CY||(y===CY&&m>CM); }
export function isCalCurrent(m,y){ return m===CM&&y===CY; }
export function getPK(cadence,m,y){
  if(cadence==='monthly') return `${y}-m${m}`;
  if(cadence==='quarterly') return `${y}-q${Math.floor(m/3)}`;
  if(cadence==='semi-annual'||cadence==='cal-semi-annual') return `${y}-h${m<6?0:1}`;
  return `${y}-annual`;
}

export function getCardYearPeriods(cardKey,cadence){
  if(cadence==='feb-annual'){
    const out=[];
    const curStart=CM>=1?CY:CY-1;
    const prevStart=curStart-1;
    const {year:fy}=getCardYearStart(cardKey);
    if(fy<=prevStart) out.push({m:1,y:prevStart,pk:`feb-${prevStart}`,lbl:`Feb ${prevStart}–Jan ${prevStart+1}`,calM:1,calY:prevStart,endM:0,endY:prevStart+1});
    out.push({m:1,y:curStart,pk:`feb-${curStart}`,lbl:`Feb ${curStart}–Jan ${curStart+1}`,calM:1,calY:curStart,endM:0,endY:curStart+1});
    return out;
  }
  if(cadence==='cal-annual-overlap'){
    const years=[...new Set(getCardYearMonths(cardKey).map(mo=>mo.y))];
    const openedYear=state.cardMeta?.[cardKey]?.openedYear??CARDS[cardKey].openedYear;
    return years
      .filter(y=>!openedYear||y>=openedYear)
      .map(y=>({m:0,y,pk:`${y}-annual`,lbl:`${y}`,calM:0,calY:y}));
  }
  if(cadence==='cal-annual'){
    const {year:fy}=getCardYearStart(cardKey);
    const openedYear=state.cardMeta?.[cardKey]?.openedYear??CARDS[cardKey].openedYear;
    const out=[];
    if(fy<CY&&(!openedYear||fy>=openedYear)) out.push({m:0,y:fy,pk:`${fy}-annual`,lbl:`${fy}`,calM:0,calY:fy});
    if(!openedYear||CY>=openedYear) out.push({m:0,y:CY,pk:`${CY}-annual`,lbl:`${CY}`,calM:0,calY:CY});
    return out;
  }
  if(cadence==='cal-semi-annual'){
    const openedYear=state.cardMeta?.[cardKey]?.openedYear??CARDS[cardKey].openedYear;
    const months=getCardYearMonths(cardKey);
    const seen=new Set(),out=[];
    months.forEach(mo=>{
      const pk=getPK('cal-semi-annual',mo.m,mo.y);
      if(!seen.has(pk)){
        seen.add(pk);
        const isH1=mo.m<6;
        const endY=mo.y,endM=isH1?5:11;
        if(openedYear&&endY<openedYear) return;
        out.push({m:isH1?0:6,y:mo.y,pk,lbl:isH1?`Jan–Jun ${mo.y}`:`Jul–Dec ${mo.y}`,calM:isH1?0:6,calY:mo.y,endM,endY});
      }
    });
    return out;
  }
  const months=getCardYearMonths(cardKey);
  if(cadence==='monthly') return months.map(mo=>({m:mo.m,y:mo.y,pk:getPK(cadence,mo.m,mo.y),lbl:MONTHS[mo.m],calM:mo.m,calY:mo.y}));
  const seen=new Set(),out=[];
  if(cadence==='quarterly'){
    months.forEach(mo=>{ const pk=getPK(cadence,mo.m,mo.y); if(!seen.has(pk)){seen.add(pk);out.push({m:mo.m,y:mo.y,pk,lbl:`Q${Math.floor(mo.m/3)+1}`,calM:mo.m,calY:mo.y});} });
  } else if(cadence==='semi-annual'){
    const {year:fy,month:fm}=getCardYearStart(cardKey);
    out.push({m:months[0].m,y:months[0].y,pk:`cy-${fy}-${fm}-h1`,lbl:'H1',calM:months[0].m,calY:months[0].y,endM:months[5].m,endY:months[5].y});
    if(months[6]) out.push({m:months[6].m,y:months[6].y,pk:`cy-${fy}-${fm}-h2`,lbl:'H2',calM:months[6].m,calY:months[6].y,endM:months[11].m,endY:months[11].y});
  } else {
    const {year:fy,month:fm}=getCardYearStart(cardKey);
    out.push({m:months[0].m,y:months[0].y,pk:`cy-${fy}-${fm}-annual`,lbl:`${MONTHS[months[0].m]} ${months[0].y}–${MONTHS[months[11].m]} ${months[11].y}`,calM:months[0].m,calY:months[0].y,endM:months[11].m,endY:months[11].y});
  }
  return out;
}

export function getYTDPeriods(cadence){
  const SY=state.selectedYear;
  const isCurrentYear=SY===CY;
  const isFutureYear=SY>CY;
  const lastMonth=isCurrentYear?CM:(isFutureYear?-1:11);
  if(cadence==='feb-annual'){
    const curStart=SY>=CY&&CM>=1?CY:SY;
    return [{m:1,y:curStart,pk:`feb-${curStart}`,lbl:`Feb ${curStart}–Jan ${curStart+1}`,calM:1,calY:curStart,endM:0,endY:curStart+1}];
  }
  if(cadence==='cal-annual-overlap') return getYTDPeriods('cal-annual');
  if(cadence==='monthly') return Array.from({length:lastMonth+1},(_,m)=>({m,y:SY,pk:getPK(cadence,m,SY),lbl:MONTHS[m],calM:m,calY:SY}));
  if(cadence==='quarterly'){ const seen=new Set(),out=[]; for(let m=0;m<=lastMonth;m++){ const pk=getPK(cadence,m,SY); if(!seen.has(pk)){seen.add(pk);out.push({m,y:SY,pk,lbl:`Q${Math.floor(m/3)+1}`,calM:m,calY:SY});} } return out; }
  if(cadence==='semi-annual'||cadence==='cal-semi-annual'){
    const out=[{m:0,y:SY,pk:getPK('cal-semi-annual',0,SY),lbl:`H1 (Jan–Jun ${SY})`,calM:0,calY:SY,endM:5,endY:SY}];
    if(lastMonth>=6) out.push({m:6,y:SY,pk:getPK('cal-semi-annual',6,SY),lbl:`H2 (Jul–Dec ${SY})`,calM:6,calY:SY,endM:11,endY:SY});
    return out;
  }
  return [{m:0,y:SY,pk:`${SY}-annual`,lbl:`${SY}`,calM:0,calY:SY}];
}

export function isPFuture(p){ return isCalFuture(p.calM,p.calY); }
export function isPCurrent(cadence,p){
  if(cadence==='monthly') return isCalCurrent(p.calM,p.calY);
  if(cadence==='quarterly') return Math.floor(p.calM/3)===Math.floor(CM/3)&&p.calY===CY;
  if(cadence==='semi-annual'){ const s=p.calY*12+p.calM,e=(p.endY||CY)*12+(p.endM!==undefined?p.endM:11),n=CY*12+CM; return n>=s&&n<=e; }
  if(cadence==='cal-semi-annual'){ const s=p.calY*12+p.calM,e=p.calY*12+(p.endM!==undefined?p.endM:11),n=CY*12+CM; return n>=s&&n<=e; }
  if(cadence==='cal-annual'||cadence==='cal-annual-overlap') return p.calY===CY;
  if(cadence==='feb-annual'){ const s=p.calY*12+1,e=(p.endY||p.calY+1)*12+(p.endM!==undefined?p.endM:0),n=CY*12+CM; return n>=s&&n<=e; }
  return !isPFuture(p);
}
export function isYTDCurrent(cadence,p){
  if(state.selectedYear<CY) return false;
  if(cadence==='monthly') return isCalCurrent(p.calM,p.calY);
  if(cadence==='quarterly') return Math.floor(p.calM/3)===Math.floor(CM/3)&&p.calY===CY;
  if(cadence==='semi-annual'||cadence==='cal-semi-annual'){ const s=p.calY*12+p.calM,e=p.calY*12+(p.endM!==undefined?p.endM:11),n=CY*12+CM; return n>=s&&n<=e; }
  if(cadence==='feb-annual'){ const s=p.calY*12+1,e=(p.endY||p.calY+1)*12+(p.endM!==undefined?p.endM:0),n=CY*12+CM; return n>=s&&n<=e; }
  return false;
}
// Calendar-cadence period containing today. Card-year periods are built from
// the 12 months starting at the last anniversary, so between the 1st of the
// fee month and the fee day today sits just past that window (e.g. Oct 1 with
// an Oct 14 renewal) and the current quarter/half/month isn't in the list.
// Falling back to the previous period there showed last quarter's claimed
// credits as this quarter's.
function calendarCurrentPeriod(cadence){
  if(cadence==='monthly') return {pk:getPK(cadence,CM,CY),lbl:MONTHS[CM]};
  if(cadence==='quarterly') return {pk:getPK(cadence,CM,CY),lbl:`Q${Math.floor(CM/3)+1}`};
  if(cadence==='cal-semi-annual') return {pk:getPK(cadence,CM,CY),lbl:CM<6?`Jan–Jun ${CY}`:`Jul–Dec ${CY}`};
  return null;
}
export function getCurrentPK(cardKey,cadence){
  const ps=getCardYearPeriods(cardKey,cadence);
  for(const p of ps){if(isPCurrent(cadence,p)) return p.pk;}
  const cal=calendarCurrentPeriod(cadence);
  if(cal) return cal.pk;
  let last=null; for(const p of ps){if(!isPFuture(p)) last=p;}
  return last?last.pk:ps[0].pk;
}
export function getCurrentLabel(cardKey,cadence){
  if(cadence==='monthly') return `${MONTHS_FULL[CM]} ${CY}`;
  const ps=getCardYearPeriods(cardKey,cadence);
  for(const p of ps){if(isPCurrent(cadence,p)) return p.lbl+(p.endM!==undefined&&!p.lbl.includes('–')?` (${MONTHS[p.calM]}–${MONTHS[p.endM]})`:'');}
  return calendarCurrentPeriod(cadence)?.lbl||'';
}

export function getBAmount(b,p){ return (b.decAmount&&p.m===11)?b.decAmount:b.amount; }
export function getFee(cardKey,year){
  const card=CARDS[cardKey];
  year=year||state.selectedYear;
  return (card.historicalFees&&card.historicalFees[year]!==undefined)?card.historicalFees[year]:card.fee;
}
// `expiresAfter` accepts either form:
//   {y, m}  -- m is the LAST month the benefit is available, 0-indexed.
//   {y, h}  -- older half-year form: h=0 ends in June, h=1 ends in December.
// The month form exists because several benefits end mid-half ("through Sep"),
// which the half-year form could only round to June or December.
export function expiryLastMonth(b){
  if(!b.expiresAfter) return null;
  const {y,h,m}=b.expiresAfter;
  return {y, m: m!==undefined ? m : (h===0?5:11)};
}
export function isBExpired(b,p){
  const e=expiryLastMonth(b);
  if(!e) return false;
  const pAbs=p.calY*12+p.calM;
  return pAbs>(e.y*12+e.m);
}
// A card-year or February period runs across January 1. True when it began before
// `year` and was claimed before it too, so the claim is not part of that year.
// Claims from before dates were recorded (June 2026) count toward the year the
// period began.
export function claimedInEarlierYear(startYear,redeemed,year){
  return startYear<year&&(redeemed?redeemed.year:startYear)<year;
}

// Credits in a `fourYear` section are saved under yearly keys but can only be
// used once every 4 years. After a claim, the next three yearly periods do not
// offer it. The claimed period itself always counts, so no recorded money is lost.
let _fourYearCards=null;
export function isFourYearSpent(b,viewYear,p){
  if(!_fourYearCards){
    _fourYearCards=new Map();
    Object.entries(CARDS).forEach(([ck,c])=>c.sections.forEach(s=>{ if(s.fourYear) s.benefits.forEach(x=>_fourYearCards.set(x.id,ck)); }));
  }
  const cardKey=_fourYearCards.get(b.id);
  if(!cardKey) return false;
  const at=p?p.calY*12+p.calM:viewYear===CY?CY*12+CM:viewYear*12;
  let spent=false;
  for(const [k,v] of Object.entries(state.DATA[cardKey]||{})){
    if(!v||!k.startsWith(`${b.id}__`)) continue;
    const pk=k.slice(b.id.length+2),m=/^(?:cy-(\d{4})-(\d{1,2})|(\d{4}))-annual$/.exec(pk);
    if(!m) continue;
    const start=m[1]?m[1]*12+Number(m[2]):m[3]*12;
    // With no key to compare, `at` is a month: is it inside the claimed year?
    if(p&&p.pk?p.pk===pk:at>=start&&at<start+12) return false;
    if(at>start&&at<start+48) spent=true;
  }
  return spent;
}
export function isBNotAvailable(b,viewYear,p){
  if(isFourYearSpent(b,viewYear,p)) return true;
  if(b.startsFrom){
    // Plain number: year-only granularity (available from Jan 1 of that year).
    // {y,m} object: mirrors expiresAfter's month form, for benefits that
    // start mid-year (e.g. a new credit effective a specific month).
    if(typeof b.startsFrom==='object'){
      if(p&&p.calM!==undefined){
        const startAbs=b.startsFrom.y*12+b.startsFrom.m;
        if(p.calY*12+p.calM<startAbs) return true;
      }else{
        const checkYear=p?(p.endY!==undefined?p.endY:p.calY):viewYear;
        if(checkYear<b.startsFrom.y) return true;
      }
    }else{
      const checkYear=p?(p.endY!==undefined?p.endY:p.calY):viewYear;
      if(checkYear<b.startsFrom) return true;
    }
  }
  if(b.halfStart!==undefined&&p!==undefined&&Math.floor(p.calM/6)<b.halfStart) return true;
  if(b.halfEnd!==undefined&&p!==undefined&&Math.floor(p.calM/6)>b.halfEnd) return true;
  return false;
}

// A `conditional` benefit only exists once a qualifying action unlocks it
// (e.g. Airbnb Experiences needs a prepaid Airbnb Luxe booking). Until it's
// checked off (or partly spent) for a period it counts as neither available nor missed, so it
// can't inflate value, projections or the keep/cancel verdict.
// A benefit with `unlock` is also live once the user marks that unlock for the
// period — then it counts fully, including as missed if it goes unused.
export function isCondLocked(cardKey,b,pk){ return !!b.conditional&&!(b.unlock&&isUnlocked(cardKey,b.unlock,pk))&&!isUsed(cardKey,b.id,pk)&&!(b.partial&&getPartialUsed(cardKey,b.id,pk)>0); }

// Value captured for one benefit in one period: the full amount when checked
// off, otherwise whatever was logged as partly used (capped at the amount).
// Totals use this so a partly used credit counts what was used, and only the
// unused remainder can be missed (DEV-190).
export function capturedAmt(cardKey,b,pk,amt){
  if(isUsed(cardKey,b.id,pk)) return amt;
  return b.partial?Math.min(amt,Math.max(0,getPartialUsed(cardKey,b.id,pk))):0;
}

export function calcStats(cardKey,getPsFn,isCurFn){
  const card=CARDS[cardKey]; let captured=0,missed=0,total=0;
  card.sections.forEach(s=>{ const ps=getPsFn(s.cadence); ps.forEach(p=>{ const fut=isPFuture(p),cur=isCurFn(s.cadence,p); s.benefits.forEach(b=>{ if(isBExpired(b,p)||isBNotAvailable(b,state.selectedYear,p)||isGloballySnoozed(cardKey,b.id)||isCondLocked(cardKey,b,p.pk)) return; const amt=getBAmount(b,p); total+=amt; const got=capturedAmt(cardKey,b,p.pk,amt); captured+=got; if(!fut&&!cur) missed+=amt-got; }); }); });
  return {captured,missed,total};
}

// Every claim made between two absolute months (year*12+month), as {at, amt, cadence}.
// A claim counts in the month it was made, but never later than its own period,
// so marking an old perk today does not make it new. Claims with no recorded
// date count from the month their period began.
export function claimsBetween(cardKey,from,to,{skipSnoozed=false}={}){
  const out=[],fm=getCardFeeMonth(cardKey);
  CARDS[cardKey].sections.forEach(s=>{
    periodsBetween(s.cadence,from,to+12,fm).forEach(({pk,start,end,p})=>{
      s.benefits.forEach(b=>{
        if(isBExpired(b,p)||isBNotAvailable(b,p.calY,p)||(skipSnoozed&&isGloballySnoozed(cardKey,b.id))) return;
        const amt=capturedAmt(cardKey,b,pk,getBAmount(b,p));
        if(!amt) return;
        const rd=state.redemptionDates?.[`${cardKey}__${b.id}__${pk}`];
        const at=rd?Math.min(end,rd.year*12+rd.month):start;
        if(at>=from&&at<=to) out.push({at,amt,cadence:s.cadence});
      });
    });
  });
  return out;
}
const sumClaims=list=>list.reduce((t,c)=>t+c.amt,0);

// Perk value claimed in the last 12 calendar months, this month included. Set
// against one year of fees this is a like-for-like figure.
export function capturedLast12(cardKey){
  const now=CY*12+CM;
  return sumClaims(claimsBetween(cardKey,now-11,now));
}

// Claims made since the card's current year began. calcStats() with
// getCardYearPeriods() is not this: it adds whole periods that overlap the card
// year, including perks claimed before the fee date.
export function cardYearClaims(cardKey){
  const {year,month}=getCardYearStart(cardKey,CY);
  return claimsBetween(cardKey,year*12+month,CY*12+CM,{skipSnoozed:true});
}
export function capturedCardYear(cardKey){ return sumClaims(cardYearClaims(cardKey)); }

export function metricsHTML(m1l,m1v,m2l,m2v,m3l,m3v,m4l,m4v,m4cls=''){
  return `<div class="metrics">
    <div class="metric"><div class="metric-label">${m1l}</div><div class="metric-val">${m1v}</div></div>
    <div class="metric"><div class="metric-label">${m2l}</div><div class="metric-val green">${m2v}</div></div>
    <div class="metric"><div class="metric-label">${m3l}</div><div class="metric-val blue">${m3v}</div></div>
    <div class="metric"><div class="metric-label">${m4l}</div><div class="metric-val ${m4cls}">${m4v}</div></div>
  </div>`;
}
export function progressHTML(pct,left,right){
  return `<div class="progress-wrap"><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div><div class="progress-labels"><span>${pct}% captured</span><span>${right}</span></div></div>`;
}

// ── Streak / days ──────────────────────────────────────────────────────────
export function getStreak(cardKey,benefitId){
  let streak=0,m=CM,y=CY;
  while(y>=CY-2){
    const pk=getPK('monthly',m,y);
    if(isUsed(cardKey,benefitId,pk)) streak++;
    else break;
    if(m>0) m--; else { m=11; y--; }
  }
  return streak;
}
export function getLongestStreak(cardKey,benefitId){
  const months=Object.entries(state.DATA[cardKey]||{})
    .filter(([k,v])=>v===true&&k.startsWith(`${benefitId}__`))
    .map(([k])=>{
      const m=/__(\d{4})-m(\d{1,2})$/.exec(k);
      if(!m) return null;
      return Number(m[1])*12+Number(m[2]);
    })
    .filter(v=>v!==null)
    .sort((a,b)=>a-b);
  let best=0,cur=0,prev=null;
  months.forEach(abs=>{
    cur=prev!==null&&abs===prev+1?cur+1:1;
    if(cur>best) best=cur;
    prev=abs;
  });
  return best;
}
export function daysUntilFee(cardKey){
  const fm=getCardFeeMonth(cardKey),fd=getCardFeeDay(cardKey);
  const now=new Date();
  let feeDate=new Date(now.getFullYear(),fm,fd);
  if(feeDate<=now) feeDate=new Date(now.getFullYear()+1,fm,fd);
  return Math.ceil((feeDate-now)/(1000*60*60*24));
}
export function daysUntilEOM(){
  const now=new Date();
  const eom=new Date(now.getFullYear(),now.getMonth()+1,0);
  return Math.ceil((eom-now)/(1000*60*60*24));
}
export function getUnclaimedMonthly(cardKey){
  const card=CARDS[cardKey];
  const unclaimed=[];
  card.sections.forEach(s=>{
    if(s.cadence!=='monthly') return;
    const pk=getCurrentPK(cardKey,s.cadence);
    s.benefits.forEach(b=>{
      if(isBExpired(b,{calY:CY,calM:CM,m:CM})||isBNotAvailable(b,CY,{calM:CM,calY:CY})||isGloballySnoozed(cardKey,b.id)||isCondLocked(cardKey,b,pk)) return;
      if(!isUsed(cardKey,b.id,pk)) unclaimed.push({name:bName(cardKey,b,CY),amt:getBAmount(b,{m:CM})});
    });
  });
  return unclaimed;
}
export function maxCardYearValue(cardKey){
  const card=CARDS[cardKey]; let t=0;
  card.sections.forEach(s=>{
    const ps=getCardYearPeriods(cardKey,s.cadence);
    s.benefits.forEach(b=>{
      if(isGloballySnoozed(cardKey,b.id)) return;
      ps.forEach(p=>{
        if(isBExpired(b,p)||isBNotAvailable(b,CY,p)||isCondLocked(cardKey,b,p.pk)) return;
        t+=getBAmount(b,p);
      });
    });
  });
  return t;
}

// ── Projections ────────────────────────────────────────────────────────────
// Perks that come round again within the card year, so projections repeat them.
export const isRepeatingCadence=cadence=>cadence==='monthly'||cadence==='quarterly';
export function calcCapturedByType(cardKey){
  let repeating=0,oneTime=0;
  cardYearClaims(cardKey).forEach(({amt,cadence})=>{
    if(isRepeatingCadence(cadence)) repeating+=amt;
    else oneTime+=amt;
  });
  return {repeating,oneTime};
}
export function getCardYearMonthsElapsed(cardKey){
  const {year:cyYear,month:fm}=getCardYearStart(cardKey,CY);
  const cyStartAbs=cyYear*12+fm;
  const currentAbs=CY*12+CM;
  return Math.max(1,Math.min(12,currentAbs-cyStartAbs+1));
}
export function getProjectedCapture(cardKey){
  const monthsElapsed=getCardYearMonthsElapsed(cardKey);
  const monthsRemaining=12-monthsElapsed;
  const {repeating,oneTime}=calcCapturedByType(cardKey);
  const projectedRepeating=monthsRemaining>0?(repeating/monthsElapsed)*monthsRemaining:0;
  return oneTime+repeating+projectedRepeating;
}
export function getROIGrade(fee,cardKey){
  const projected=getProjectedCapture(cardKey);
  const gap=fee-projected;
  if(gap<=0) return 'A';
  if(gap<=250) return 'B';
  if(gap<=500) return 'C';
  return 'D';
}
