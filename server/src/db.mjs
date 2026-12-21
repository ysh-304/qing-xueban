import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSchema } from './db/schema.mjs';
import { UnlockRepo } from './db/unlockRepo.mjs';
import { UserRepo } from './db/userRepo.mjs';
import { RoomRepo } from './db/roomRepo.mjs';
import { PresenceRepo } from './db/presenceRepo.mjs';
import { RoomExtrasRepo } from './db/roomExtrasRepo.mjs';

/** 基于 node:sqlite 的轻量数据访问层薄门面 */
export class MultiplayerDb {
  constructor(dbPath = ':memory:', options = {}) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    initSchema(this.db);
    this.unlockRepo = new UnlockRepo(this.db, {
      unlockCooldownMs: options.unlockCooldownMs,
    });
    this.userRepo = new UserRepo(this.db);
    this.roomRepo = new RoomRepo(this.db, this.unlockRepo, {
      maxRooms: Number.isFinite(options.maxRooms) ? options.maxRooms : 500,
    });
    this.presenceRepo = new PresenceRepo(this.db);
    this.roomExtrasRepo = new RoomExtrasRepo(this.db);
  }

  close() {
    this.db.close();
  }

  createUser(payload) {
    return this.userRepo.createUser(payload);
  }

  getUserByToken(token) {
    return this.userRepo.getUserByToken(token);
  }

  updateUserProfile(userId, patch) {
    return this.userRepo.updateUserProfile(userId, patch);
  }

  getUserRoomCode(userId) {
    return this.roomRepo.getUserRoomCode(userId);
  }

  getRoomMemberIds(rawCode) {
    return this.roomRepo.getRoomMemberIds(rawCode);
  }

  createRoom(ownerId, payload) {
    return this.roomRepo.createRoom(ownerId, payload);
  }

  joinRoom(userId, rawCode) {
    return this.roomRepo.joinRoom(userId, rawCode);
  }

  updateRoomSettings(userId, rawCode, patch) {
    return this.roomRepo.updateRoomSettings(userId, rawCode, patch);
  }

  startGroupFocus(ownerId, rawCode, focusConfig) {
    return this.roomRepo.startGroupFocus(ownerId, rawCode, focusConfig);
  }

  stopGroupFocus(ownerId, rawCode) {
    return this.roomRepo.stopGroupFocus(ownerId, rawCode);
  }

  leaveRoom(userId, rawCode) {
    return this.roomRepo.leaveRoom(userId, rawCode);
  }

  closeRoom(ownerId, rawCode) {
    return this.roomRepo.closeRoom(ownerId, rawCode);
  }

  kickMember(ownerId, rawCode, targetUserId) {
    return this.roomRepo.kickMember(ownerId, rawCode, targetUserId);
  }

  pruneInactiveRooms(staleMs, onlineUserIds, now) {
    return this.roomRepo.pruneInactiveRooms(staleMs, onlineUserIds, now);
  }

  upsertPresence(userId, payload) {
    return this.presenceRepo.upsertPresence(userId, payload);
  }

  expireStaleUnlockRequests(now) {
    return this.unlockRepo.expireStaleUnlockRequests(now);
  }

  getUnlockRequestById(requestId) {
    return this.unlockRepo.getUnlockRequestById(requestId);
  }

  cancelPendingUnlockForUser(rawCode, userId) {
    return this.unlockRepo.cancelPendingUnlockForUser(rawCode, userId);
  }

  createUnlockRequest(requesterId, rawCode, payload) {
    return this.unlockRepo.createUnlockRequest(requesterId, rawCode, payload);
  }

  respondUnlockRequest(targetUserId, rawCode, requestId, decision) {
    return this.unlockRepo.respondUnlockRequest(targetUserId, rawCode, requestId, decision);
  }

  cancelUnlockRequest(requesterId, rawCode, requestId) {
    return this.unlockRepo.cancelUnlockRequest(requesterId, rawCode, requestId);
  }

  getUserUnlockRequests(userId, rawCode) {
    return this.unlockRepo.getUserUnlockRequests(userId, rawCode);
  }

  createInteraction(fromUserId, rawCode, payload) {
    return this.roomExtrasRepo.createInteraction(fromUserId, rawCode, payload);
  }

  shareTemplate(authorId, rawCode, tpl) {
    return this.roomExtrasRepo.shareTemplate(authorId, rawCode, tpl);
  }

  deleteTemplate(userId, rawCode, templateId) {
    return this.roomExtrasRepo.deleteTemplate(userId, rawCode, templateId);
  }

  getRoomSnapshot(rawCode, onlineUserIds) {
    return this.presenceRepo.getRoomSnapshot(rawCode, onlineUserIds);
  }
}
