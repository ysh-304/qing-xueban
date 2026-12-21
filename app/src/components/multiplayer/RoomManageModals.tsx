import { ModalShell } from '../ModalShell';

interface RoomManageModalsProps {
  profileModalOpen: boolean;
  editNickname: string;
  onChangeNickname: (val: string) => void;
  onCloseProfile: () => void;
  onSaveProfile: () => Promise<void>;
  teamModalOpen: boolean;
  editTeamName: string;
  editTeamMax: number;
  currentMemberCount: number;
  savingTeam: boolean;
  onChangeTeamName: (val: string) => void;
  onChangeTeamMax: (val: number) => void;
  onCloseTeam: () => void;
  onSaveTeam: () => Promise<void>;
}

export function RoomManageModals(props: RoomManageModalsProps) {
  return (
    <>
      <ModalShell open={props.profileModalOpen} onClose={props.onCloseProfile} title="修改共学昵称">
        <div className="space-y-3">
          <input
            type="text"
            maxLength={16}
            value={props.editNickname}
            onChange={(e) => props.onChangeNickname(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={!props.editNickname.trim()}
            onClick={() => void props.onSaveProfile()}
            className="w-full rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            保存昵称
          </button>
        </div>
      </ModalShell>

      <ModalShell open={props.teamModalOpen} onClose={props.onCloseTeam} title="编辑小队信息">
        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              小队名称（1~20 字）
            </label>
            <input
              type="text"
              maxLength={20}
              value={props.editTeamName}
              onChange={(e) => props.onChangeTeamName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              人数上限（2~6 人）
            </label>
            <select
              value={props.editTeamMax}
              onChange={(e) => props.onChangeTeamMax(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {[2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n} disabled={n < props.currentMemberCount}>
                  {n} 人
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={props.savingTeam || !props.editTeamName.trim()}
            onClick={() => void props.onSaveTeam()}
            className="w-full rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {props.savingTeam ? '保存中…' : '保存小队设置'}
          </button>
        </div>
      </ModalShell>
    </>
  );
}
