import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { ActivityIndicator, AppState, BackHandler, ScrollView, StyleSheet, TextInput, View } from 'react-native';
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

type Totals = {
  first_day:string|null; free_orders:number; free_cost:number; paid_orders:number; paid_total:number;
  free_customers:number; paid_customers:number; ordered:number; fresh:number; returning:number;
  registered:number; never:number;
};
type Section = 'customers'|'offers'|'accounts'|'orders'|'updates';
const sections:[Section,string,string][] = [
  ['customers','حركة الزباين','الجدد واللي رجعوا، يوم بيوم'],
  ['offers','أداء العروض','مين أخد هدية ورجع دفع'],
  ['accounts','الحسابات','حصة لبّيك وتكلفة العروض'],
  ['orders','حركة الطلبات والمحلات','المرسلة، الملغاة، ساعة الذروة، أكثر المحلات'],
  ['updates','تحديثات التطبيق','وين وصل آخر تحديث'],
];
const spans = ['اليوم','الأسبوع','الكل'];
const dayMonth = (date:string) => +date.slice(8)+'/'+ +date.slice(5,7);

function useToday() {
  const [now,setNow]=useState(today);
  useEffect(()=>{
    const interval=setInterval(()=>setNow(today()),30000);
    const sub=AppState.addEventListener('change',()=>setNow(today()));
    return ()=>{clearInterval(interval);sub.remove();};
  },[]);
  return now;
}

/** One owner report, kept fresh: read at start, when an order moves, when the app comes back, and every minute. */
function useLive<T>(fn:'owner_delivery_analytics'|'owner_delivery_totals', args:Record<string,string|null>, view?:string) {
  const key = fn+JSON.stringify(args);
  // While only a detail of the same view is being read, the page keeps what it shows.
  const shown = view ?? key;
  const [result,setResult] = useState<{key:string; shown:string; data:T|null|'missing'}>();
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
        const {data,error}=await client.rpc(fn,JSON.parse(key.slice(fn.length))).abortSignal(controller.signal);
        // The database does not have this report yet: the page says so instead of «try again».
        const missing=!!error && (error.code==='PGRST202' || error.code==='42883');
        if(active) setResult({key,shown,data:missing?'missing':error?null:data as T});
      } catch {
        if(active) setResult({key,shown,data:null});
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
  },[fn,key,shown,round]);
  return {data:!supabase?null:result?.shown===shown?result.data:undefined,fresh:result?.key===key,live,busy,reload:()=>refresh(n=>n+1)};
}

/** The page: the simple totals first, then one row per detailed section; a row opens that section as its own page. */
export function OwnerAnalytics(props:Props) {
  const [section,setSection]=useState<Section|null>(null);
  const [span,setSpan]=useState(2);
  useEffect(()=>{
    if(!section) return;
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{setSection(null);return true;});
    return ()=>sub.remove();
  },[section]);
  const close=()=>setSection(null);
  if(section==='updates') return <UpdatesPage {...props} onBack={close}/>;
  if(section) return <SectionPage {...props} section={section} onBack={close}/>;
  return <TotalsPage {...props} span={span} setSpan={setSpan} open={setSection}/>;
}

function TotalsPage({palette:c,Shell,onBack,span,setSpan,open}:Props&{span:number;setSpan:(n:number)=>void;open:(s:Section)=>void}) {
  const now=useToday();
  const from=span===2?null:shift(now,span?-6:0);
  const {data:t,busy,live,reload}=useLive<Totals>('owner_delivery_totals',{p_from:from,p_to:now});
  const card=[s.card,{backgroundColor:c.surface,borderColor:c.border}];
  const text=(value:ReactNode,size=14,color=c.text,bold=true)=>
    <Text style={{color,fontSize:size,fontWeight:bold?'800':'500',textAlign:'right'}}>{value}</Text>;
  const pair=(label:string,value:string)=><View style={s.line}>{text(label,14,c.muted)}{text(value,16)}</View>;
  const box=(title:string,count:number,label:string,amount:number,dot:string)=><View style={[s.box,{borderColor:c.border,backgroundColor:c.raised}]}>
    <View style={[s.line,{justifyContent:'center'}]}><View style={[s.dot,{backgroundColor:dot}]}/>{text(title,14)}</View>
    <Text style={{color:c.text,fontSize:34,fontWeight:'900',textAlign:'center'}}>{count}</Text>
    <Text style={{color:c.muted,fontSize:12,fontWeight:'800',textAlign:'center'}}>طلب</Text>
    <View style={{height:1,backgroundColor:c.border,alignSelf:'stretch',marginVertical:6}}/>
    <Text style={{color:c.muted,fontSize:12,fontWeight:'800',textAlign:'center'}}>{label}</Text>
    <Text style={{color:c.text,fontSize:17,fontWeight:'900',textAlign:'center'}}>{money(amount)}</Text>
  </View>;
  const tile=(count:number,label:string)=><View style={[s.tile,{borderColor:c.border,backgroundColor:c.raised}]}>
    <Text style={{color:c.text,fontSize:22,fontWeight:'900',textAlign:'center'}}>{count}</Text>
    <Text style={{color:c.muted,fontSize:11.5,fontWeight:'800',textAlign:'center'}}>{label}</Text>
  </View>;
  const orders=t && t!=='missing' ? t.paid_orders+t.free_orders : 0;
  return <Shell title="الإحصائيات" subtitle="" onBack={onBack} refreshing={busy} onRefresh={reload} keyboard={false}
    actions={text(!t||t==='missing'?'':live?'● مباشر':'تحديث كل دقيقة',12,live?c.accent:c.muted)}>
    <View style={[s.line,{backgroundColor:c.surface,padding:4,borderRadius:16}]}>
      {spans.map((label,i)=><Pressable key={label} onPress={()=>setSpan(i)} accessibilityRole="button" accessibilityState={{selected:span===i}}
        style={[s.tab,{flex:1,backgroundColor:span===i?c.primary:'transparent'}]}>
        {text(label,13,span===i?c.surface:c.text)}
      </Pressable>)}
    </View>
    {t===undefined?<ActivityIndicator color={c.primary}/>:t===null?
      <Pressable onPress={reload} style={card}>{text('تعذّر تحميل الإحصائيات. اضغط للمحاولة مجدداً.')}</Pressable>:t==='missing'?
      <View style={card}>{text('هالأرقام لسّا ما تفعّلت بقاعدة البيانات. الأقسام تحت شغّالة.')}</View>:<>
      {text(span===2?(t.first_day?'من أول طلب ('+dayMonth(t.first_day)+') لحد اليوم':'من أول يوم لحد اليوم'):span?'آخر ٧ أيام':'اليوم بس',12,c.muted,false)}
      {text('التوصيل',20)}
      <View style={card}>
        <View style={[s.line,{alignItems:'stretch',gap:8}]}>
          {box('بأجرة',t.paid_orders,'مجموع أجرة التوصيل',t.paid_total,c.primary)}
          {box('ببلاش',t.free_orders,'كلفة التوصيل المجاني',t.free_cost,c.accent)}
        </View>
        {orders>0 && <>
          <View style={[s.line,{gap:2,height:12}]}>
            {t.paid_orders>0 && <View style={{flex:t.paid_orders,alignSelf:'stretch',borderRadius:6,backgroundColor:c.primary}}/>}
            {t.free_orders>0 && <View style={{flex:t.free_orders,alignSelf:'stretch',borderRadius:6,backgroundColor:c.accent}}/>}
          </View>
          <View style={s.line}>{text('بأجرة '+Math.round(100*t.paid_orders/orders)+'%',12,c.muted)}{text('ببلاش '+(100-Math.round(100*t.paid_orders/orders))+'%',12,c.muted)}</View>
        </>}
        <View style={{height:1,backgroundColor:c.border}}/>
        {pair('كل الطلبات اللي وصلت',orders+' طلب')}
      </View>
      {text('الزباين',20)}
      <View style={card}>
        <View style={[s.line,{alignItems:'stretch',gap:6}]}>
          {tile(t.registered,span===2?'سجّلوا بالتطبيق':span?'سجّلوا هالأسبوع':'سجّلوا اليوم')}
          {span===2?tile(t.ordered,'طلبوا مرة عالأقل'):tile(t.fresh,'طلبوا أول طلب')}
          {span===2?tile(t.never,'ما طلبوا أبداً'):tile(t.returning,'رجعوا طلبوا')}
        </View>
        {pair('زباين طلبوا بأجرة',String(t.paid_customers))}
        {pair('زباين طلبوا ببلاش',String(t.free_customers))}
      </View>
      {text('منحسب الطلبات اللي وصلت وتسوّت بس، بتوقيت دمشق، بدون الأرشيف. الطلب الهاتفي بينحسب طلب وما بينحسب زبون.',12,c.muted,false)}
    </>}
    {text('تفاصيل أكتر',20)}
    <View style={[card,{gap:0,paddingVertical:2}]}>
      {sections.map(([id,title,about],i)=><Pressable key={id} onPress={()=>open(id)} accessibilityRole="button" accessibilityLabel={title}
        style={[s.line,{minHeight:58,borderTopWidth:i?1:0,borderTopColor:c.border}]}>
        <View style={{flex:1,gap:1}}>{text(title,16)}{text(about,12,c.muted,false)}</View>
        <SymbolView name={{ios:'chevron.left',android:'chevron_left',web:'chevron_left'}} tintColor={c.muted} size={20}/>
      </Pressable>)}
    </View>
  </Shell>;
}

function UpdatesPage({palette:c,Shell,onBack}:Props) {
  const [round,setRound]=useState(0);
  return <Shell title="تحديثات التطبيق" subtitle="" onBack={onBack} refreshing={false} onRefresh={()=>setRound(n=>n+1)} keyboard actions={null}>
    <OwnerUpdateStats palette={c} round={round}/>
  </Shell>;
}

function SectionPage({palette:c,Shell,onBack,openOrder,section}:Props&{section:Exclude<Section,'updates'>}) {
  const now=useToday();
  const [period,setPeriod]=useState(2);
  const [range,setRange]=useState([shift(now,-6),now]);
  const [draft,setDraft]=useState<string[]|null>(null);
  const [detail,setDetail]=useState('');
  const [from,to]=period===3?range:[shift(now,[0,-1,-6][period]),shift(now,period===1?-1:0)];
  const {data,fresh,busy,live,reload}=useLive<Report>('owner_delivery_analytics',{p_from:from,p_to:to,p_detail:section==='offers'?detail:''},from+'/'+to);
  const r=data==='missing'?null:data;
  const canApply=draft && draft.every(valid) && draft[0]<=draft[1] && draft[1]<=now && shift(draft[0],30)>=draft[1];
  const card=[s.card,{backgroundColor:c.surface,borderColor:c.border}];
  const line={height:1,backgroundColor:c.border};
  const text=(value:ReactNode,size=14,color=c.text,bold=true)=>
    <Text style={{color,fontSize:size,fontWeight:bold?'800':'500',textAlign:'right'}}>{value}</Text>;
  const pair=(label:string,value:string,color=c.text)=><View style={s.row}>{text(label)}{text(value,16,color)}</View>;
  const max=Math.max(1,...(r?.days.flatMap(([,a,b])=>[a,b])??[]));
  const orderButton=(id:string,label:string)=><Pressable key={id} onPress={()=>openOrder(id)} style={s.action}>
    {text(label+'  #'+id.slice(0,6),14,c.primary)}</Pressable>;
  return <Shell title={sections.find(([id])=>id===section)![1]} subtitle="" onBack={onBack} refreshing={busy} onRefresh={reload} keyboard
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
      {section==='customers' && <>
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
      </>}
      {section==='offers' && <>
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
          {detail===kind && !fresh && <ActivityIndicator color={c.primary}/>}
          {detail===kind && fresh && r.people?.map(person=><View key={person.order}>
            <View style={line}/>
            <View style={s.row}><View style={{flex:1}}>{text(person.name||'بدون اسم')}</View>
              {text(person.paid?'رجع ودفع':'لسّا ما دفع توصيل',12,person.paid?c.accent:c.muted)}</View>
            <View style={[s.row,{flexWrap:'wrap'}]}>{orderButton(person.order,'العرض')}
              {person.paid?.map(id=>orderButton(id,'مدفوع'))}</View>
          </View>)}
        </View>;
      })}
      {text('منحسب اللي استفادوا بالفترة المحددة ورجعوا دفعوا بعدها لحد اليوم.',12,c.muted,false)}
      </>}
      {section==='accounts' && <>
      <View style={card}>
        {pair('حصة لبّيك قبل الخصم',money(r.gross))}
        {pair('تكلفة العروض على لبّيك',money(r.gross-r.net),c.danger)}
        <View style={line}/>
        {pair('صافي العمولة',money(r.net),c.primary)}
        {text('إجمالي خصومات التوصيل '+money(r.discount)+'، شامل حصّة السائق. صافي العمولة قبل مصاريف التشغيل.',12,c.muted,false)}
      </View>
      </>}
      {section==='orders' && <>
      <View style={card}>
        {pair('الطلبات المرسلة',String(r.total))}
        {pair('الملغاة',r.cancelled+'  ·  '+percent(r.cancelled,r.total))}
        {pair('ساعة الذروة',r.peak===null?'—':String(r.peak).padStart(2,'0')+':00')}
        {!!r.stores?.length && <><View style={line}/>{text('أكثر المحلات طلباً',16)}
          {r.stores.map(([name,count],i)=><View key={i}>{pair(name,String(count),c.accent)}</View>)}</>}
      </View>
      </>}
      {section!=='offers' && text('بتوقيت دمشق، بدون الأرشيف. الزباين والعروض والعمولات والمحلات حسب الطلبات المسلّمة والمسوّاة.',12,c.muted,false)}
    </>}
  </Shell>;
}

const s=StyleSheet.create({
  row:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:6},
  // The totals page reads right to left: the first item of a line sits on the right.
  line:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6},
  card:{padding:14,borderRadius:20,borderWidth:1,gap:10},
  tab:{borderRadius:12,alignItems:'center',justifyContent:'center',minHeight:42},
  box:{flex:1,borderWidth:1,borderRadius:16,paddingVertical:12,paddingHorizontal:8,gap:1},
  tile:{flex:1,borderWidth:1,borderRadius:14,paddingVertical:10,paddingHorizontal:4,gap:2,justifyContent:'center'},
  dot:{width:10,height:10,borderRadius:5},
  action:{minHeight:40,alignItems:'center',justifyContent:'center',paddingHorizontal:6},
  field:{flex:1,textAlign:'center',padding:10,borderWidth:1,borderRadius:12},
  ring:{width:86,height:86,justifyContent:'center',alignItems:'center'},
});