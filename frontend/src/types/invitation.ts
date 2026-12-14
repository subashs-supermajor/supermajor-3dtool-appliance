export interface WorkspaceInvitation {
  id: string;
  workspaceName: string;
  workspaceOwnerKey: string;
  inviterId: string;
  inviterName: string;
  inviterEmail: string;
  inviteeName: string;
  inviteeEmail: string;
  role: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  createdAt: string;
  respondedAt?: string;
}

export interface UserNotification {
  id: string;
  recipientEmail: string;
  recipientId?: string;
  title: string;
  message: string;
  type:
    | 'INVITE_RECEIVED'
    | 'INVITE_ACCEPTED'
    | 'INVITE_DECLINED'
    | 'ADMIN_MENTION'
    | 'EDITOR_CHANGE'
    | 'COMMENT_ADDED'
    | 'UPDATE'
    | 'INFO';
  read: boolean;
  createdAt: string;
  invitationId?: string;
  actorName?: string;
  actorEmail?: string;
  projectId?: string;
  modelId?: string;
}
