import {
  arrayUnion,
  collection,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { getToken } from 'firebase/messaging';
import {
  db,
  getFirebaseMessagingSafe,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { NotificationEventType, UserRole } from '../types/campusgate';

export async function dispatchAppNotification(params: {
  recipientUid?: string | null;
  recipientEmail?: string | null;
  recipientRole: UserRole;
  passId?: string | null;
  eventType: NotificationEventType;
  title: string;
  body: string;
  hasFcmToken?: boolean;
}): Promise<void> {
  const batch = writeBatch(db);
  const notifRef = doc(collection(db, 'notifications'));
  const deliveryInAppRef = doc(collection(db, 'notificationDeliveries'));
  const now = serverTimestamp();

  batch.set(notifRef, {
    id: notifRef.id,
    recipientUid: params.recipientUid || null,
    recipientEmail: params.recipientEmail || null,
    recipientRole: params.recipientRole,
    passId: params.passId || null,
    eventType: params.eventType,
    title: params.title.slice(0, 160),
    body: params.body.slice(0, 500),
    read: false,
    createdAt: now,
  });

  batch.set(deliveryInAppRef, {
    id: deliveryInAppRef.id,
    notificationId: notifRef.id,
    recipientUid: params.recipientUid || null,
    channel: 'in_app',
    status: 'delivered',
    providerMessage: 'Stored in Firestore notifications feed',
    createdAt: now,
  });

  if (params.hasFcmToken) {
    const fcmDeliveryRef = doc(collection(db, 'notificationDeliveries'));
    batch.set(fcmDeliveryRef, {
      id: fcmDeliveryRef.id,
      notificationId: notifRef.id,
      recipientUid: params.recipientUid || null,
      channel: 'fcm_web_push',
      status: import.meta.env.VITE_USE_CLOUD_FUNCTIONS === 'true' ? 'queued' : 'unconfigured',
      providerMessage:
        import.meta.env.VITE_USE_CLOUD_FUNCTIONS === 'true'
          ? 'Queued for FCM Cloud Function dispatch'
          : 'Enable Cloud Functions for background FCM delivery',
      createdAt: now,
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `notifications/${notifRef.id}`);
  }
}

export async function markNotificationAsRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function enableBrowserPushNotifications(uid: string): Promise<{
  ok: boolean;
  message: string;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, message: 'Web notifications are not supported in this browser.' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, message: 'Notification permission was denied.' };
  }

  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;
  if (!vapidKey || vapidKey.trim().length === 0) {
    return {
      ok: true,
      message:
        'Browser notification permission granted. Add VITE_FIREBASE_VAPID_KEY to register FCM push tokens.',
    };
  }

  try {
    const messaging = await getFirebaseMessagingSafe();
    if (!messaging) {
      return { ok: false, message: 'Firebase Messaging is unsupported in this browser context.' };
    }
    const swReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    const token = await getToken(messaging, {
      vapidKey: vapidKey.trim(),
      serviceWorkerRegistration: swReg,
    });
    if (!token) {
      return { ok: false, message: 'Could not retrieve an FCM registration token.' };
    }
    await updateDoc(doc(db, 'users', uid), {
      fcmTokens: arrayUnion(token),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, message: 'FCM Web Push notifications enabled for this device.' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Failed to register FCM token.',
    };
  }
}
