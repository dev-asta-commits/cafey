import { createTRPCReact } from '@trpc/react-query';
import type { AppRouter } from '@syncfocus/backend/router';

export const trpc = createTRPCReact<AppRouter>();
