import React, { useEffect, useRef, useState } from 'react';
import { BellIcon } from '../icons';
import { NotificationPopover } from '../editor/NotificationPopover';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../services/db/database';

interface NotificationBellProps {
  projectId?: string;
  modelId?: string;
  modelName?: string;
  buttonClassName?: string;
}

export const NotificationBell: React.FC<NotificationBellProps> = ({
  projectId,
  modelId,
  modelName,
  buttonClassName = 'ib',
}) => {
  const { currentUser } = useAuth();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const email = (currentUser?.email || '').toLowerCase().trim();
    const refreshUnread = () => {
      setUnreadCount(email ? db.getUnreadNotificationCount(email) : 0);
    };
    refreshUnread();
    window.addEventListener('sm_notifications_updated', refreshUnread);
    window.addEventListener('storage', refreshUnread);
    return () => {
      window.removeEventListener('sm_notifications_updated', refreshUnread);
      window.removeEventListener('storage', refreshUnread);
    };
  }, [currentUser?.email]);

  return (
    <div className="notif-wrap">
      <button
        ref={btnRef}
        type="button"
        className={buttonClassName}
        aria-label="Notifications"
        aria-expanded={open}
        title="Notifications"
        onClick={() => setOpen((prev) => !prev)}
      >
        <BellIcon size={14} />
        {unreadCount > 0 && <span className="notif-dot" aria-hidden="true" />}
      </button>
      <NotificationPopover
        isOpen={open}
        anchorEl={btnRef.current}
        projectId={projectId}
        modelId={modelId}
        modelName={modelName}
        onClose={() => setOpen(false)}
      />
    </div>
  );
};
