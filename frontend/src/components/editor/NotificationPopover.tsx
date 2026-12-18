import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { db } from '../../services/db/database';
import { UserNotification } from '../../types/invitation';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../state/store';
import { formatLastWorked } from '../../utils/dateFormat';

interface NotificationPopoverProps {
  isOpen: boolean;
  anchorEl: HTMLElement | null;
  projectId?: string;
  modelId?: string;
  modelName?: string;
  onClose: () => void;
}

const typeLabel = (type: UserNotification['type']): string => {
  switch (type) {
    case 'INVITE_ACCEPTED':
      return 'Invite Accepted';
    case 'INVITE_DECLINED':
      return 'Invite Declined';
    case 'INVITE_RECEIVED':
      return 'Invite';
    case 'ADMIN_MENTION':
      return 'Mention';
    case 'EDITOR_CHANGE':
      return 'Editor Update';
    case 'COMMENT_ADDED':
      return 'Comment';
    case 'UPDATE':
      return 'Update';
    default:
      return 'Notice';
  }
};

export const NotificationPopover: React.FC<NotificationPopoverProps> = ({
  isOpen,
  anchorEl,
  projectId,
  modelId,
  modelName,
  onClose,
}) => {
  const { currentUser, role } = useAuth();
  const { teamMembers, showToast } = useStore();
  const popRef = useRef<HTMLDivElement>(null);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [commentText, setCommentText] = useState('');
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 52, right: 16 });

  const userEmail = (currentUser?.email || '').toLowerCase().trim();
  const actorName =
    [currentUser?.firstName, currentUser?.lastName].filter(Boolean).join(' ').trim() ||
    currentUser?.username ||
    currentUser?.email ||
    'User';
  const targetLabel = modelName || 'workspace';

  const loadNotifications = () => {
    if (!userEmail) {
      setNotifications([]);
      return;
    }
    setNotifications(db.getNotificationsForUser(userEmail));
  };

  useEffect(() => {
    loadNotifications();
    const handleUpdate = () => loadNotifications();
    window.addEventListener('sm_notifications_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('sm_notifications_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, [userEmail]);

  useLayoutEffect(() => {
    if (!isOpen || !anchorEl) return;
    const updatePos = () => {
      const rect = anchorEl.getBoundingClientRect();
      setPos({
        top: Math.round(rect.bottom + 8),
        right: Math.max(12, Math.round(window.innerWidth - rect.right)),
      });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [isOpen, anchorEl]);

  useEffect(() => {
    if (!isOpen) return;
    loadNotifications();
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popRef.current &&
        !popRef.current.contains(target) &&
        anchorEl &&
        !anchorEl.contains(target)
      ) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen, anchorEl, onClose]);

  if (!isOpen) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleSendComment = (e: React.FormEvent) => {
    e.preventDefault();
    const text = commentText.trim();
    if (!text) return;

    const collaboratorEmails = new Set<string>();
    (teamMembers || []).forEach((m) => {
      if (m.status !== 'Invited' && m.email) {
        collaboratorEmails.add(m.email.toLowerCase().trim());
      }
    });
    db.getInvitations()
      .filter((inv) => inv.status === 'ACCEPTED' && inv.inviterEmail)
      .forEach((inv) => collaboratorEmails.add(inv.inviterEmail.toLowerCase().trim()));
    collaboratorEmails.delete(userEmail);

    const isAdminOrMention = role === 'ADMIN' || role === 'SUPER_ADMIN' || text.includes('@');
    const recipients = Array.from(collaboratorEmails);

    if (recipients.length > 0) {
      db.notifyUsers(recipients, {
        title: isAdminOrMention
          ? `${actorName} mentioned you on ${targetLabel}`
          : `${actorName} commented on ${targetLabel}`,
        message: text,
        type: isAdminOrMention ? 'ADMIN_MENTION' : 'COMMENT_ADDED',
        actorName,
        actorEmail: userEmail,
        projectId,
        modelId,
      });
      showToast('Comment sent to collaborators');
    } else {
      showToast('No other active collaborators to notify yet');
    }
    setCommentText('');
  };

  return createPortal(
    <div
      ref={popRef}
      className="notif-popover"
      role="dialog"
      aria-label="Notifications"
      style={{ top: `${pos.top}px`, right: `${pos.right}px` }}
    >
      <div className="notif-popover__head">
        <div className="notif-popover__title">
          <span>Notifications</span>
          {unreadCount > 0 && <span className="notif-popover__badge">{unreadCount}</span>}
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            className="notif-popover__mark"
            onClick={() => db.markNotificationsRead(userEmail)}
          >
            Mark all read
          </button>
        )}
      </div>

      <div className="notif-popover__list">
        {notifications.length === 0 ? (
          <div className="notif-popover__empty">
            No notifications yet. Invite acceptances, admin mentions, editor changes, and comments appear here.
          </div>
        ) : (
          notifications.slice(0, 30).map((n) => (
            <div key={n.id} className="notif-row">
              <button
                type="button"
                className={`notif-item ${!n.read ? 'notif-item--unread' : ''}`}
                onClick={() => {
                  if (!n.read) db.markNotificationRead(n.id);
                }}
              >
                <div className="notif-item__top">
                  <span className="notif-item__tag">{typeLabel(n.type)}</span>
                  <span className="notif-item__time">{formatLastWorked(n.createdAt)}</span>
                </div>
                <div className="notif-item__title">{n.title}</div>
                <div className="notif-item__msg">{n.message}</div>
              </button>
              <button
                type="button"
                className="notif-item__remove"
                aria-label={`Remove notification: ${n.title}`}
                title="Remove"
                onClick={() => db.removeNotification(n.id)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ))
        )}
      </div>

      <form className="notif-popover__compose" onSubmit={handleSendComment}>
        <input
          type="text"
          className="notif-popover__input"
          placeholder="Comment or @mention collaborators…"
          value={commentText}
          onChange={(e) => setCommentText(e.target.value)}
        />
        <button type="submit" className="btn btn-pri" disabled={!commentText.trim()}>
          Send
        </button>
      </form>
    </div>,
    document.body
  );
};
