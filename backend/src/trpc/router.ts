import { router } from './init';
import { authRouter } from './routers/auth';
import { statsRouter } from './routers/stats';
import { friendsRouter } from './routers/friends';
import { roomRouter } from './routers/room';
import { prefsRouter } from './routers/prefs';
import { paletteRouter } from './routers/palette';

export const appRouter = router({
  auth: authRouter,
  stats: statsRouter,
  friends: friendsRouter,
  room: roomRouter,
  prefs: prefsRouter,
  palette: paletteRouter,
});

export type AppRouter = typeof appRouter;
