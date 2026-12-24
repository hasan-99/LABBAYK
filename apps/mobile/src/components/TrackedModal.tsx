import { useEffect, useId } from 'react';
import { Modal as NativeModal, type ModalProps } from 'react-native';
import { setUpdateHold } from '@/lib/update-holds';

/**
 * The app's Modal. It is React Native's own, plus one thing: while it is open, a freshly downloaded app
 * version waits. Every sheet, confirmation and form window is opened by someone in the middle of doing
 * something, and a restart would close it under their finger.
 */
export function Modal(props: ModalProps) {
  const key = `window:${useId()}`;
  const open = props.visible !== false;
  useEffect(() => { setUpdateHold(key, open, 'soft'); return () => setUpdateHold(key, false, 'soft'); }, [key, open]);
  return <NativeModal {...props} />;
}
