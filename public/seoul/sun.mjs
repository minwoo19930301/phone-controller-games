// Approximate solar position at the gate, using NOAA's fractional-year equations.
// Time is a civil date and local decimal hour in UTC+9. Direction from scene to sun.
export function sunDirection(year,month,day,hour) {
 const r=Math.PI/180,lat=37.57595*r,lon=126.976815
 const jan=Date.UTC(year,0,1)
 const n=(Date.UTC(year,month-1,day)-jan)/86400000
 const a=2*Math.PI*(n+(hour-12)/24)/((Date.UTC(year+1,0,1)-jan)/86400000)
 const c=Math.cos,s=Math.sin
 const delta=.006918-.399912*c(a)+.070257*s(a)-.006758*c(2*a)+.000907*s(2*a)-.002697*c(3*a)+.00148*s(3*a)
 const eq=229.18*(.000075+.001868*c(a)-.032077*s(a)-.014615*c(2*a)-.040849*s(2*a))
 const h=r*(hour*15+eq/4+lon-9*15-180)
 const x=-c(delta)*s(h),y=s(lat)*s(delta)+c(lat)*c(delta)*c(h),z=s(lat)*c(delta)*c(h)-c(lat)*s(delta)
 return {x,y,z,elevation:Math.asin(y)/r,azimuth:(Math.atan2(x,-z)/r+360)%360}
}
export function seoulNow(now=Date.now()){
 const d=new Date(now+9*3600000)
 return [d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate(),d.getUTCHours()+d.getUTCMinutes()/60]
}
