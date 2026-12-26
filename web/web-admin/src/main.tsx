import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import { Shell } from '@/components/Shell';
import { AuthProvider } from '@/lib/auth';
import { Bookings } from '@/pages/Bookings';
import { EmailsPage } from '@/pages/Emails';
import { LoginPage } from '@/pages/Login';
import { NetworkPage } from '@/pages/Network';
import { Overview } from '@/pages/Overview';
import { Timetable } from '@/pages/Timetable';
import { UsersPage } from '@/pages/Users';
import './index.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, retry: 1, refetchOnWindowFocus: false } } });

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <Shell />,
    children: [
      { path: '/', element: <Overview /> },
      { path: '/timetable', element: <Timetable /> },
      { path: '/bookings', element: <Bookings /> },
      { path: '/network', element: <NetworkPage /> },
      { path: '/users', element: <UsersPage /> },
      { path: '/emails', element: <EmailsPage /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
        <Toaster position="top-center" richColors />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
