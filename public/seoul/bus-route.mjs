import {groundY} from './levels.mjs'

const lane=z=>26+.027*z
function route(z){
 if(z<88)return 30.1
 if(z<119)return 30.1+(lane(119)-30.1)*(z-88)/31
 if(z<254||z>=480)return lane(z)
 if(z<306)return lane(254)+(37.5-lane(254))*(z-254)/52
 if(z<=446)return 37.5
 return 37.5+(lane(480)-37.5)*(z-446)/34
}

// The bus starts and finishes beyond the playable area. The wheelbase
// chord keeps its heading smooth at the transitions into the underpass.
export function busAt(t){
 const z=24+Math.max(0,Math.min(20,t))*31.5,x=route(z)
 return {x,y:groundY(x,z),z,a:Math.atan2(route(z+3)-route(z-3),-6)}
}
