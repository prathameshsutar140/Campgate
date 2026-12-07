import React, { useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import {
  enableBrowserPushNotifications,
  markNotificationAsRead,
} from '../services/notificationService';
import type { AppNotification } from '../types/campusgate';
import { formatTimestamp } from './StatusText';

interface NotificationsPanelProps {
  uid: string;
  notifications: AppNotification[];
}

export const NotificationsPanel: React.FC<NotificationsPanelProps> = ({
  uid,
  notifications,
}) => {
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [markError, setMarkError] = useState<string | null>(null);
  const sorted = [...notifications].sort(
    (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
  );

  const handleEnablePush = async () => {
    const res = await enableBrowserPushNotifications(uid);
    setPushStatus(res.message);
  };

  const handleMarkRead = async (notificationId: string) => {
    setMarkError(null);
    try {
      await markNotificationAsRead(notificationId);
    } catch (err) {
      setMarkError(
        err instanceof Error ? err.message : 'Unable to mark notification as read.'
      );
    }
  };

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-slate-700 dark:text-slate-300" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Notifications ({sorted.filter((n) => !n.read).length} unread)
          </h3>
        </div>
        <button
          type="button"
          onClick={() => void handleEnablePush()}
          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          Enable FCM Push Alerts
        </button>
      </div>

      {pushStatus && (
        <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
          {pushStatus}
        </p>
      )}

      {markError && (
        <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg p-3">
          {markError}
        </p>
      )}

      {sorted.length === 0 ? (
        <p className="text-sm text-slate-500 py-4">No notifications yet.</p>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {sorted.map((n) => (
            <div
              key={n.id}
              className={`py-3 flex items-start justify-between gap-3 ${
                n.read ? 'opacity-70' : ''
              }`}
            >
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  {n.title}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">{n.body}</p>
                <p className="text-[11px] font-mono text-slate-400">
                  {formatTimestamp(n.createdAt)} · {n.eventType}
                </p>
              </div>
              {!n.read && (
                <button
                  type="button"
                  onClick={() => void handleMarkRead(n.id)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 whitespace-nowrap"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
