"use client";
import * as React from "react";
import { useReferenceRef } from "../../lib/cojeev/reference-ref";
import "../../styles/cojeev/caret-swap.css";
import { bounded,caretFrame } from "../../lib/cojeev/reference-text-math";
import { useReferenceText,useReferenceClock,type ReferenceTextSize } from "../../lib/cojeev/reference-text-motion";
export type CaretSwapProps=Omit<React.ComponentProps<"div">,"children">&{fromText:string;toText:string;duration?:number;paused?:boolean;replayKey?:string|number;size?:ReferenceTextSize};
function subscribeReducedMotion(listener: () => void) {
 const query = window.matchMedia('(prefers-reduced-motion: reduce)');
 query.addEventListener('change', listener);
 return () => query.removeEventListener('change', listener);
}
const readReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A caret expands right-to-left, collapses, then types whole graphemes into the reserved footprint. */
export function CaretSwap({fromText,toText,duration=4200,paused=false,replayKey=0,size="default",className,ref,...props}:CaretSwapProps){
 const {host:hostRef,running}=useReferenceText(paused),[progress,setProgress]=React.useState(0);
 const reducedMotion = React.useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => true);
 const cycle=bounded(duration,1600,12000,4200);
 useReferenceClock(running,time=>{const p=bounded(time/cycle,0,1,1);setProgress(p);return p<1;},`${replayKey}:${fromText}:${toText}:${cycle}`);
 const state=caretFrame(fromText,toText,reducedMotion?1:progress);
 return <div {...props} ref={useReferenceRef(hostRef,ref)} data-slot="caret-swap" data-size={size} data-running={running&&progress<1} data-state={state.phase} className={["v-caret-swap",className].filter(Boolean).join(" ")}>
 <span className="v-caret-swap__accessible">{toText}</span>
 <span aria-hidden="true" className="v-caret-swap__frame"><span className="v-caret-swap__measure">{fromText}<span className="v-caret-swap__caret" /></span><span className="v-caret-swap__measure">{toText}<span className="v-caret-swap__caret" /></span>
 <span className="v-caret-swap__text">{state.text}{state.phase === 'typing' && <span className="v-caret-swap__caret" />}</span>
 {(state.phase==="covering"||state.phase==="collapsing")&&<span className="v-caret-swap__block" style={{width:`${state.cover*100}%`,left:state.phase==="collapsing"?0:undefined,right:state.phase==="covering"?0:undefined}}/>}
 </span></div>;
}
