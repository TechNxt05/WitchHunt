'use client';

import type { ChatMessageView, GameView } from '@witches/shared-types';
import { ROLES } from '@witches/game-modes/roles';
import { Flag, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { VillagerFace } from '@/components/ui';
import { reportPlayerApi } from '@/services/api';

export type DrawerTab = 'events' | 'votes' | 'chat' | 'notes' | 'people';
const TABS: Array<[DrawerTab, string]> = [
  ['events', 'Events'],
  ['votes', 'Votes'],
  ['chat', 'Chat'],
  ['notes', 'Notes'],
  ['people', 'People'],
];
type Channel = ChatMessageView['channel'];
const CHANNEL_NAME: Record<Channel, string> = { PUBLIC: 'Village', WITCH: 'Coven', AFTERLIFE: 'The dead', ANGEL: 'Angels', DEMON: 'Demons' };

export function Drawer({
  game,
  chat,
  tab,
  onTab,
  onClose,
  send,
  practice = false,
}: {
  game: GameView;
  chat: ChatMessageView[];
  tab: DrawerTab;
  onTab: (t: DrawerTab) => void;
  onClose: () => void;
  send: (event: string, payload: Record<string, unknown>) => void;
  practice?: boolean;
}) {
  return (
    <aside
      data-guide="drawer"
      aria-label="Match journal"
      className="panel slab fixed inset-x-0 bottom-0 z-30 flex h-[72dvh] flex-col rounded-t sm:inset-x-auto sm:bottom-4 sm:right-4 sm:top-20 sm:h-auto sm:w-[23rem] sm:rounded"
    >
      <div className="flex items-stretch border-b border-bone/15 pl-1">
        <div role="tablist" aria-label="Match journal" className="flex flex-1">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls="journal"
              onClick={() => onTab(id)}
              className={`min-h-11 flex-1 px-1.5 text-[15px] font-bold ${tab === id ? 'text-ember underline decoration-2 underline-offset-8' : 'text-bone-dim'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} aria-label="Close journal" className="grid w-11 place-items-center">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
      <div id="journal" role="tabpanel" aria-labelledby={`tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {tab === 'events' && <Events game={game} />}
        {tab === 'votes' && <Votes game={game} />}
        {tab === 'chat' && <Chat game={game} chat={chat} send={send} />}
        {tab === 'notes' && <Notes gameId={game.gameId} />}
        {tab === 'people' && <People game={game} canReport={!practice} />}
      </div>
    </aside>
  );
}

function Events({ game }: { game: GameView }) {
  return (
    <ol className="space-y-3">
      {[...game.publicEvents].reverse().map((e) => (
        <li key={e.id} className="leading-snug">
          <span className="text-bone-dim">Round {e.roundNumber}. </span>
          {e.message}
        </li>
      ))}
    </ol>
  );
}

function Votes({ game }: { game: GameView }) {
  if (game.voteHistory.length === 0) return <p className="text-bone-dim">Nobody has voted yet. Each count is written here once it closes.</p>;
  return (
    <div className="space-y-6">
      {[...game.voteHistory].reverse().map((v) => (
        <section key={`${v.roundNumber}${v.isRevote ? 'b' : 'a'}`}>
          <h3 className="font-display text-xl">
            Day {v.roundNumber}{v.isRevote && ', second vote'}: {v.sparedPlayerName ? `the rope snapped for ${v.sparedPlayerName}` : v.eliminatedPlayerName ? `${v.eliminatedPlayerName} was hanged` : v.wasTie ? 'a tie, nobody hanged' : 'nobody hanged'}
          </h3>
          <table className="mt-1 w-full text-left">
            <thead className="sr-only">
              <tr>
                <th>Voter</th>
                <th>Voted for</th>
              </tr>
            </thead>
            <tbody>
              {v.votes.map((b) => (
                <tr key={b.voterId} className="border-t border-bone/10">
                  <td className="py-1 pr-3">{b.voterName}</td>
                  <td className="py-1 text-right text-ember">
                    {b.haunted ? (
                      <><s className="text-bone-dim">{b.targetName}</s> <span className="text-witch">not counted</span></>
                    ) : (
                      b.targetName ?? <span className="text-bone-dim">Abstained</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

function Chat({ game, chat, send }: { game: GameView; chat: ChatMessageView[]; send: (event: string, payload: Record<string, unknown>) => void }) {
  const self = game.self;
  const text = game.communicationPreference === 'INTEGRATED_TEXT';
  const open: Record<Channel, boolean> = {
    PUBLIC: Boolean(text && self?.isAlive && ['DISCUSSION', 'VOTING', 'DAWN'].includes(game.phase)),
    WITCH: Boolean(self?.faction === 'WITCH' && self.isAlive && game.phase === 'NIGHT'),
    AFTERLIFE: Boolean(self && !self.isAlive && !self.spirit),
    ANGEL: self?.spirit === 'angel',
    DEMON: self?.spirit === 'demon',
  };
  const shown = (['PUBLIC', 'WITCH', 'AFTERLIFE', 'ANGEL', 'DEMON'] as Channel[]).filter(
    (c) =>
      (c === 'PUBLIC' && text) ||
      (c === 'WITCH' && self?.faction === 'WITCH') ||
      (c !== 'PUBLIC' && c !== 'WITCH' && open[c]) ||
      chat.some((m) => m.channel === c)
  );
  const [picked, setPicked] = useState<Channel | null>(null);
  const channel = picked && shown.includes(picked) ? picked : (shown.find((c) => open[c]) ?? shown[0]);
  const [draft, setDraft] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const messages = chat.filter((m) => m.channel === channel);

  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would take for a cleanup.
    void end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages.length, channel]);

  if (!channel) {
    return (
      <p className="text-bone-dim">
        This village talks {game.communicationPreference === 'FACE_TO_FACE' ? 'face to face' : 'over a voice call'}, so there is no
        public text chat. {game.hasSpirits ? 'Angels can write to Angels here, and Demons to Demons.' : 'The dead can write to each other here.'}
      </p>
    );
  }
  return (
    <div className="flex h-full flex-col">
      {shown.length > 1 && (
        <div className="mb-3 flex gap-2">
          {shown.map((c) => (
            <button key={c} type="button" aria-pressed={c === channel} onClick={() => setPicked(c)} className="choice min-h-9 px-3 text-[15px] font-bold">
              {CHANNEL_NAME[c]}
            </button>
          ))}
        </div>
      )}
      <div role="log" className="min-h-0 flex-1 space-y-2 overflow-y-auto">
        {messages.length === 0 && <p className="text-bone-dim">Nobody has said anything yet.</p>}
        {messages.map((m) => (
          <p key={m.id} className="break-words leading-snug">
            <strong className="text-ember">{m.senderName}</strong> {m.content}
          </p>
        ))}
        <div ref={end} />
      </div>
      {open[channel] ? (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const content = draft.trim();
            if (!content) return;
            send('chat:send', { channel, content });
            setDraft('');
          }}
        >
          <input className="field" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={400} aria-label={`Message to ${CHANNEL_NAME[channel]}`} placeholder="Say something" />
          <button type="submit" className="btn btn-ember px-3.5" aria-label="Send">
            <Send className="h-5 w-5" aria-hidden />
          </button>
        </form>
      ) : (
        <p className="hint mt-3">
          {channel === 'WITCH' ? 'The coven can only whisper at night.' : self ? 'You cannot write here right now.' : 'Onlookers can read but not write.'}
        </p>
      )}
    </div>
  );
}

function Notes({ gameId }: { gameId: string }) {
  const key = `witches_notes_${gameId}`;
  const [text, setText] = useState('');
  useEffect(() => setText(localStorage.getItem(key) ?? ''), [key]);
  return (
    <label className="flex h-full flex-col">
      <span className="hint mb-2">Kept on this device only. Nobody else can read it.</span>
      <textarea
        className="field min-h-48 flex-1 resize-none"
        aria-label="Private notes"
        value={text}
        placeholder="Who claimed what? Who voted together?"
        onChange={(e) => {
          setText(e.target.value);
          localStorage.setItem(key, e.target.value);
        }}
      />
    </label>
  );
}

function People({ game, canReport }: { game: GameView; canReport: boolean }) {
  const [about, setAbout] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState<string | null>(null);

  async function report(e: React.FormEvent) {
    e.preventDefault();
    try {
      await reportPlayerApi(about!, reason.trim(), game.gameId);
      setNote('Thank you. The report was sent to the people who run this server.');
      setAbout(null);
      setReason('');
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'The report could not be sent.');
    }
  }

  return (
    <div className="space-y-3">
      {note && <p role="status" className="text-witch">{note}</p>}
      <ul className="space-y-3">
        {game.players.map((p) => (
          <li key={p.playerId}>
            <div className="flex items-center gap-3">
              <VillagerFace avatar={p.avatar} gone={!p.isAlive} className="h-11 w-11" />
              <div className="min-w-0 flex-1 leading-tight">
                <div className="truncate font-bold">{p.displayName}</div>
                <div className="text-[15px] text-bone-dim">
                  {p.isAlive ? 'Alive' : p.revealedRole ? `Dead, was the ${ROLES[p.revealedRole].name}` : 'Dead'}
                  {!p.isConnected && ', away'}
                </div>
              </div>
              {canReport && game.self && p.playerId !== game.self.playerId && (
                <button type="button" className="btn btn-quiet" onClick={() => setAbout(about === p.playerId ? null : p.playerId)}>
                  <Flag className="h-4 w-4" aria-hidden /> Report
                </button>
              )}
            </div>
            {about === p.playerId && (
              <form onSubmit={report} className="mt-2 space-y-2">
                <label>
                  <span className="label">What did {p.displayName} do?</span>
                  <textarea className="field" rows={2} minLength={3} maxLength={300} required value={reason} onChange={(e) => setReason(e.target.value)} />
                </label>
                <button type="submit" className="btn btn-blood">Send report</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
