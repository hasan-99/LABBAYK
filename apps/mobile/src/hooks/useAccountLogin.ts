import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export function useLoginIdentity() {
  const [phone, setPhone] = useState<string | null | undefined>(undefined);
  const [email, setEmail] = useState('');
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.auth.getSession().then(({ data }) => { if (live) { setPhone(data.session?.user.phone || null); setEmail(data.session?.user.email || ''); } });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => { if (live) { setPhone(session?.user.phone || null); setEmail(session?.user.email || ''); } });
    return () => { live = false; data.subscription.unsubscribe(); };
  }, []);
  return { phone, setPhone, email };
}

export function usePasswordStatus() {
  // null while asking; 'unknown' when the database cannot tell (older database or no connection).
  const [status, setStatus] = useState<'set' | 'none' | 'unknown' | null>(null);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.rpc('my_password_set').then(({ data, error }) => {
      if (live) setStatus(error ? 'unknown' : data === true ? 'set' : 'none');
    }, () => { if (live) setStatus('unknown'); });
    return () => { live = false; };
  }, []);
  return { status, setStatus };
}
