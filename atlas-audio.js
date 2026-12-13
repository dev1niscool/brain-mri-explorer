// A local, opt-in sonification. The two voices read the windowed section's
// mean brightness and its area. There is no microphone or recorded audio.
const notes=[0,2,4,7,9,12,14,16,19,21,24,26,28];
const hz=n=>146.8324*2**(n/12);
export const interval=.575;
export class Score {
  async open(){
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context)throw new Error('Audio unavailable');
    const context=this.context=new Context();
    await context.resume();
    this.master=context.createGain();
    this.master.gain.value=.32;
    const delay=context.createDelay(1);
    delay.delayTime.value=interval*.75;
    const echo=context.createGain();echo.gain.value=.21;
    this.master.connect(context.destination);
    this.master.connect(delay);delay.connect(echo);echo.connect(context.destination);echo.connect(delay);
  }
  ring(time,index,row) {
    const ctx=this.context;
    // Closely spaced upper partials give the leading note a soft bell timbre.
    const pitch=notes[Math.round(row.tone*(notes.length-1))];
    const body=notes[Math.round(row.area*7)]-12;
    const add=(semitones,volume,duration,pan,detune=0)=>{
      const note=ctx.createOscillator(),envelope=ctx.createGain();
      note.type='sine';note.frequency.value=hz(semitones);note.detune.value=detune;
      const param=envelope.gain;
      param.setValueAtTime(.00001,time);
      param.exponentialRampToValueAtTime(volume,time+.04);
      param.exponentialRampToValueAtTime(.00001,time+duration);
      note.connect(envelope);
      if(ctx.createStereoPanner){
        const stage=ctx.createStereoPanner();stage.pan.value=pan;
        envelope.connect(stage);stage.connect(this.master);
      }else envelope.connect(this.master);
      note.start(time);note.stop(time+duration+.04);
    };
    const pan=Math.sin((index-4)*.51)*.54;
    const gain=.17+row.area*.08;
    add(pitch,gain,2.8,pan);
    add(pitch+12,gain*.34,1.72,-pan,3);
    add(pitch+19,gain*.11,1.08,pan,-5);
    add(body,.21,3.16,-pan*.45);
  }
  play(score){
    this.start=this.context.currentTime+.025;
    this.next=0;
    this.schedule=()=>{
      const now=this.context.currentTime;
      while(this.next<22&&this.start+this.next*interval<now+.22){
        const index=this.next+4;
        this.ring(Math.max(now,this.start+this.next*interval),index,score[index]);
        this.next++;
      }
      if(this.next===22)clearInterval(this.timer);
    };
    this.timer=setInterval(this.schedule,95);
    this.schedule();
  }
  get position(){return Math.max(0,(this.context.currentTime-this.start)/interval)}
  stop(){
    clearInterval(this.timer);
    const ctx=this.context;
    if(!ctx||ctx.state==='closed')return;
    this.master?.gain.setTargetAtTime(.0001,ctx.currentTime,.023);
    setTimeout(()=>ctx.close().catch(()=>{}),160);
  }
}
