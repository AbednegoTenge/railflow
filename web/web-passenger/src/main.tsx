import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import { RequireAuth, Shell } from '@/components/Shell';
import { AuthProvider } from '@/lib/auth';
import { LoginPage, RegisterPage } from '@/pages/Auth';
import { BookingDetail } from '@/pages/BookingDetail';
import { Home } from '@/pages/Home';
import { MyTrips } from '@/pages/MyTrips';
import { PayPage } from '@/pages/Pay';
import { SearchPage } from '@/pages/Search';
import { SeatsPage } from '@/pages/Seats';
import { TrackAll, TrackTrip } from '@/pages/Track';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false } },
});

const router = createBrowserRouter([
  {
    element: <Shell />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/search', element: <SearchPage /> },
      { path: '/trips/:tripId/seats', element: <SeatsPage /> },
      {
        path: '/bookings/:id/pay',
        element: (
          <RequireAuth>
            <PayPage />
          </RequireAuth>
        ),
      },
      {
        path: '/bookings/:id',
        element: (
          <RequireAuth>
            <BookingDetail />
          </RequireAuth>
        ),
      },
      {
        path: '/trips',
        element: (
          <RequireAuth>
            <MyTrips />
          </RequireAuth>
        ),
      },
      { path: '/track', element: <TrackAll /> },
      { path: '/track/:tripId', element: <TrackTrip /> },
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '*', element: <div className="py-24 text-center text-slate-500">Page not found</div> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
        <Toaster position="top-center" richColors closeButton />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
