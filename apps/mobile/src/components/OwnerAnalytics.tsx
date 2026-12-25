import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { ActivityIndicator, AppState, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Svg, { Circle } from 'react-native-svg';
import { AppText as Text } from '@/components/AppText';
import { OwnerUpdateStats } from '@/components/OwnerUpdateStats';
import { Pressable } from '@/components/PressableFeedback';
import { supabase } from '@/lib/supabase';
import { moneyText } from '@/lib/money';

type Palette = Record<'text'|'muted'|'primary'|'surface'|'border'|'accent'|'danger'|'raised', string>;
type ShellProps = { title: string; subtitle: string; onBack: () => void; children: ReactNode;
  refreshing: boolean; onRefresh: () => void; actions: ReactNode; keyboard: boolean };
type Props = { palette: Palette; Shell: ComponentType<ShellProps>; onBack: () => void; openOrder: (id:string) => void };
type Report = {
  new:number; repeat:number; days:[string,number,number][]; offers:Record<string,[number,number]>|null;
  people:{name:string|null;order:string;paid:string[]|null}[]|null;
  gross:number; net:number; discount:number; stores:[string,number][]|null;
  total:number; cancelled:number; peak:number|null;
};
const day = 86400000;
const today = () => new Date(Date.now()+3*3600000).toISOString().slice(0,10);
const shift = (date:string,n:number) => new Date(Date.parse(date)+n*day).toISOString().slice(0,10);
const valid = (date:string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && shift(date,0)===date;
const labels = ['اليوم','أمس','آخر ٧ أيام','مخصص'];
const weekdays = ['أحد','إثنين','ثلاثاء','أربعاء','خميس','جمعة','سبت'];
const money = moneyText; // stored amounts are hundredths of a pound: money.ts
const percent = (n:number,total:number) => total ? +(100*n/total).toFixed(1)+'%' : '—';

function useReport(from:string,to:string,detail:string) {
  const key = [from,to].join('/');
  const [result,setResult] = useState<{key:string; detail:string; data:Report|null}>();
  const [live,setLive] = useState(false);
  const [busy,setBusy] = useState(false);
  const [round,refresh] = useState(0);
  useEffect(()=>{
    const client=supabase;
    if (!client) return;
    let active=true, fetching=false, pending=false;
    let timer:ReturnType<typeof setTimeout>;
    async function read() {
      if (!active || !client) return;
      if (fetching) { pending=true; return; }
      fetching=true;
      setBusy(true);
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),15000);
      try {
        const {data,error}=await client.rpc('owner_delivery_analytics',{p_from:from,p_to:to,p_detail:detail})
          .abortSignal(controller.signal);
        if(active) setResult({key,detail,data:error?null:data as Report});
      } catch {
        if(active) setResult({key,detail,data:null});
      } finally {
        clearTimeout(timeout);
        fetching=false;
        if(active) setBusy(false);
        if(active && pending) { pending=false; schedule(); }
      }
    }
    function schedule() {
      clearTimeout(timer);
      timer=setTimeout(read,400);
    }
    const initial=setTimeout(()=>{if(active){setLive(false);void read();}},0);
    const channel=client.channel('owner-analytics-'+Date.now())
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'order_events'},schedule)
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:'admin_order_revision'},schedule)
      .subscribe(status=>{
        if (!active) return;
        setLive(status==='SUBSCRIBED');
        if(status==='SUBSCRIBED') schedule();
      });
    const resume=AppState.addEventListener('change',state=>{ if(state==='active') schedule(); });
    const poll=setInterval(()=>{if(AppState.currentState!=='background') void read();},60000);
    return ()=>{ active=false; clearTimeout(initial); clearTimeout(timer); clearInterval(poll); resume.remove(); void client.removeChannel(channel); };
  },[key,from,to,detail,round]);
  return {loadedDetail:result?.detail,report:!supabase?null:result?.key===key?result.data:undefined,live,busy,reload:()=>refresh(n=>n+1)};
}

export function OwnerAnalytics({palette:c,Shell,onBack,openOrder}:Props) {
  const [now,setNow]=useState(today);
  const [period,setPeriod]=useState(2);
  const [range,setRange]=useState([shift(now,-6),now]);
  const [draft,setDraft]=useState<string[]|null>(null);
  const [detail,setDetail]=useState('');
  useEffect(()=>{
    const interval=setInterval(()=>setNow(today()),30000);
    const sub=AppState.addEventListener('change',()=>setNow(today()));
    return ()=>{clearInterval(interval);sub.remove();};
  },[]);
  const [from,to]=period===3?range:[shift(now,[0,-1,-6][period]),shift(now,period===1?-1:0)];
  const {report:r,loadedDetail,busy,live,reload}=useReport(from,to,detail);
  const [updatesRound,setUpdatesRound]=useState(0);
  const canApply=draft && draft.every(valid) && draft[0]<=draft[1] && draft[1]<=now && shift(draft[0],30)>=draft[1];
  const card=[s.card,{backgroundColor:c.surface,borderColor:c.border}];
  const line={height:1,backgroundColor:c.border};
  const text=(value:ReactNode,size=14,color=c.text,bold=true)=>
    <Text style={{color,fontSize:size,fontWeight:bold?'800':'500',textAlign:'right'}}>{value}</Text>;
  const pair=(label:string,value:string,color=c.text)=><View style={s.row}>{text(label)}{text(value,16,color)}</View>;
  const max=Math.max(1,...(r?.days.flatMap(([,a,b])=>[a,b])??[]));
  const orderButton=(id:string,label:string)=><Pressable key={id} onPress={()=>openOrder(id)} style={s.action}>
    {text(label+'  #'+id.slice(0,6),14,c.primary)}</Pressable>;
  return <Shell title="الإحصائيات" subtitle="" onBack={onBack} refreshing={busy} onRefresh={()=>{reload();setUpdatesRound(n=>n+1);}} keyboard
    actions={text(!r?'':live?'● مباشر':'تحديث كل دقيقة',12,live?c.accent:c.muted)}>
    <View style={[s.row,{backgroundColor:c.surface,padding:4,borderRadius:16}]}>
      {labels.map((label,i)=><Pressable key={label} onPress={()=>{
        if(i===3) {setDraft([from,to]);return;}
        setDraft(null);setPeriod(i);setDetail('');
      }} style={[s.tab,{flex:i===2?1.45:1,backgroundColor:period===i?c.primary:'transparent'}]}>
        {text(label,13,period===i?c.surface:c.text)}
      </Pressable>)}
    </View>
    {draft && <View style={card}>
      {text('من تاريخ · إلى تاريخ  (سنة-شهر-يوم)')}
      <View style={s.row}>{draft.map((v,i)=><TextInput key={i} value={v} accessibilityLabel={i?'إلى':'من'}
        autoCorrect={false} selectTextOnFocus maxLength={10} keyboardType="number-pad"
        onChangeText={input=>{
          const digits=input.replace(/[٠-٩]/g,x=>String(x.charCodeAt(0)-1632)).replace(/\D/g,'').slice(0,8);
          const date=[digits.slice(0,4),digits.slice(4,6),digits.slice(6)].filter(Boolean).join('-');
          setDraft(draft.map((x,j)=>i===j?date:x));
        }} style={[s.field,{color:c.text,borderColor:c.border}]}/>)}</View>
      {!canApply && text('حدّد فترة صحيحة لغاية اليوم، أقصاها ٣١ يوم.',13,c.danger)}
      <View style={s.row}><Pressable disabled={!canApply} style={s.action}
        onPress={()=>{setRange(draft);setPeriod(3);setDraft(null);setDetail('');}}>{text('تطبيق',15,canApply?c.primary:c.muted)}</Pressable>
        <Pressable style={s.action} onPress={()=>setDraft(null)}>{text('إلغاء')}</Pressable></View>
    </View>}
    {period===3 && text(from+'  —  '+to,13,c.muted)}
    {r===undefined?<ActivityIndicator color={c.primary}/>:r===null?
      <Pressable onPress={reload} style={card}>{text('تعذّر تحميل الإحصائيات. اضغط للمحاولة مجدداً.')}</Pressable>:<>
      {text('حركة الزباين',20)}
      <View style={card}>
        <View style={s.row}>
          {text('● زباين جدد',14,c.primary)}
          {text('● زباين رجعوا',14,c.accent)}
        </View>
        <View style={s.row}>{text(r.new,28)}{text(r.repeat,28)}</View>
        <ScrollView horizontal contentContainerStyle={{flexGrow:1,flexDirection:'row-reverse'}} showsHorizontalScrollIndicator={r.days.length>7}>
          {r.days.map(([d,a,b])=><View key={d} style={{flex:1,minWidth:39,alignItems:'center',gap:6}}>
            <View style={{height:112,flexDirection:'row-reverse',gap:3,alignItems:'flex-end'}}>
              {[a,b].map((n,i)=><View key={i} style={{alignItems:'center'}}>
                {n>0 && text(n,11,c.muted)}
                <View style={{height:n*90/max,width:11,borderTopLeftRadius:5,borderTopRightRadius:5,backgroundColor:i?c.accent:c.primary}}/>
              </View>)}
            </View>
            {text(r.days.length>7?d.slice(5):weekdays[new Date(d).getUTCDay()],11)}
          </View>)}
        </ScrollView>
        {text('الجديد أول طلب إله، والعائد طلب مرة تانية. ممكن ينحسب بالاتنين بنفس الفترة.',12,c.muted,false)}
      </View>
      {text('أداء العروض',20)}
      {(['welcome','gift'] as const).map(kind=>{
        const [n,b]=r.offers?.[kind]??[0,0];
        if(!n && kind==='gift') return null;
        return <View style={card} key={kind}>
          <View style={s.row}>
            <View style={{flex:1,gap:5}}>
              <View style={[s.row,{justifyContent:'flex-start'}]}>
                <SymbolView name={{ios:'gift',android:'redeem',web:'redeem'}} tintColor={c.primary} size={22}/>
                {text(kind==='welcome'?'هدية الترحيب':'هدايا شخصية',17)}
              </View>
              {text(n+' استفادوا من العرض',14,c.text,false)}
              {text(b+' رجعوا ودفعوا أجرة التوصيل',14,c.text,false)}
            </View>
            <View style={s.ring}>
              <Svg width={86} height={86} style={StyleSheet.absoluteFill}>
                <Circle cx={43} cy={43} r={37} fill="none" stroke={c.border} strokeWidth={8}/>
                {b>0 && <Circle cx={43} cy={43} r={37} fill="none" stroke={c.primary} strokeWidth={8}
                  strokeLinecap="round" strokeDasharray={[74*Math.PI*b/n,74*Math.PI]} transform="rotate(-90 43 43)"/>}
              </Svg>
              {text(percent(b,n),17)}
            </View>
          </View>
          {!!n && <><View style={line}/>
            <Pressable style={s.action} onPress={()=>setDetail(detail===kind?'':kind)}>
              {text(detail===kind?'إخفاء الزباين':'عرض الزباين  ←',16,c.primary)}
            </Pressable>
          </>}
          {detail===kind && loadedDetail!==kind && <ActivityIndicator color={c.primary}/>}
          {detail===kind && loadedDetail===kind && r.people?.map(person=><View key={person.order}>
            <View style={line}/>
            <View style={s.row}><View style={{flex:1}}>{text(person.name||'بدون اسم')}</View>
              {text(person.paid?'رجع ودفع':'لسّا ما دفع توصيل',12,person.paid?c.accent:c.muted)}</View>
            <View style={[s.row,{flexWrap:'wrap'}]}>{orderButton(person.order,'العرض')}
              {person.paid?.map(id=>orderButton(id,'مدفوع'))}</View>
          </View>)}
        </View>;
      })}
      {text('منحسب اللي استفادوا بالفترة المحددة ورجعوا دفعوا بعدها لحد اليوم.',12,c.muted,false)}
      {text('الحسابات',20)}
      <View style={card}>
        {pair('حصة لبّيك قبل الخصم',money(r.gross))}
        {pair('تكلفة العروض على لبّيك',money(r.gross-r.net),c.danger)}
        <View style={line}/>
        {pair('صافي العمولة',money(r.net),c.primary)}
        {text('إجمالي خصومات التوصيل '+money(r.discount)+'، شامل حصّة السائق. صافي العمولة قبل مصاريف التشغيل.',12,c.muted,false)}
      </View>
      {text('حركة الطلبات',20)}
      <View style={card}>
        {pair('الطلبات المرسلة',String(r.total))}
        {pair('الملغاة',r.cancelled+'  ·  '+percent(r.cancelled,r.total))}
        {pair('ساعة الذروة',r.peak===null?'—':String(r.peak).padStart(2,'0')+':00')}
        {!!r.stores?.length && <><View style={line}/>{text('أكثر المحلات طلباً',16)}
          {r.stores.map(([name,count],i)=><View key={i}>{pair(name,String(count),c.accent)}</View>)}</>}
      </View>
      {text('بتوقيت دمشق، بدون الأرشيف. الزباين والعروض والعمولات والمحلات حسب الطلبات المسلّمة والمسوّاة.',12,c.muted,false)}
    </>}
    <OwnerUpdateStats palette={c} round={updatesRound}/>
  </Shell>;
}

const s=StyleSheet.create({
  row:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:6},
  card:{padding:14,borderRadius:20,borderWidth:1,gap:10},
  tab:{borderRadius:12,alignItems:'center',justifyContent:'center',minHeight:42},
  action:{minHeight:40,alignItems:'center',justifyContent:'center',paddingHorizontal:6},
  field:{flex:1,textAlign:'center',padding:10,borderWidth:1,borderRadius:12},
  ring:{width:86,height:86,justifyContent:'center',alignItems:'center'},
});
