import { createBrowserRouter, Navigate } from 'react-router';
import { FullPageStatus } from './FullPageStatus.tsx';
import { NotFoundPage } from './NotFoundPage.tsx';
import { PublicLayout } from './PublicLayout.tsx';
import { RootRedirect } from './RequireRole.tsx';
import { RouteError } from './RouteError.tsx';

/**
 * Every screen is its own bundle: sign-in pages load on their own, and Admin and Learner
 * screens load only after sign-in.
 */
export const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    hydrateFallbackElement: <FullPageStatus />,
    children: [
      { index: true, element: <RootRedirect /> },
      {
        element: <PublicLayout />,
        children: [
          {
            path: 'sign-in',
            lazy: async () => ({
              Component: (await import('../features/auth/SignInPage.tsx')).SignInPage,
            }),
          },
          {
            path: 'sign-up',
            lazy: async () => ({
              Component: (await import('../features/auth/SignUpPage.tsx')).SignUpPage,
            }),
          },
          {
            path: 'forgot-password',
            lazy: async () => ({
              Component: (await import('../features/auth/ForgotPasswordPage.tsx'))
                .ForgotPasswordPage,
            }),
          },
          {
            path: 'set-password',
            lazy: async () => ({
              Component: (await import('../features/auth/SetPasswordPage.tsx')).SetPasswordPage,
            }),
          },
          {
            path: 'verify/:reference?',
            lazy: async () => ({
              Component: (await import('../features/certificates/VerifyCertificatePage.tsx'))
                .VerifyCertificatePage,
            }),
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      {
        path: 'admin',
        lazy: async () => ({ Component: (await import('./AdminShell.tsx')).AdminShell }),
        children: [
          { index: true, element: <Navigate to="dashboard" replace /> },
          {
            path: 'dashboard',
            lazy: async () => ({
              Component: (await import('../features/performance/AdminDashboardPage.tsx'))
                .AdminDashboardPage,
            }),
          },
          {
            path: 'courses',
            lazy: async () => ({
              Component: (await import('../features/courses/CoursesPage.tsx')).CoursesPage,
            }),
          },
          {
            path: 'courses/:courseId',
            lazy: async () => ({
              Component: (await import('../features/courses/CourseEditorPage.tsx'))
                .CourseEditorPage,
            }),
          },
          {
            path: 'courses/:courseId/assessments',
            lazy: async () => ({
              Component: (await import('../features/assessments/CourseAssessmentsPage.tsx'))
                .CourseAssessmentsPage,
            }),
          },
          {
            path: 'courses/:courseId/assessments/:assessmentId',
            lazy: async () => ({
              Component: (await import('../features/assessments/AssessmentBuilderPage.tsx'))
                .AssessmentBuilderPage,
            }),
          },
          {
            path: 'courses/:courseId/performance',
            lazy: async () => ({
              Component: (await import('../features/performance/CoursePerformancePage.tsx'))
                .CoursePerformancePage,
            }),
          },
          {
            path: 'courses/:courseId/performance/:enrolmentId',
            lazy: async () => ({
              Component: (await import('../features/performance/LearnerPerformancePage.tsx'))
                .LearnerPerformancePage,
            }),
          },
          {
            path: 'grading',
            lazy: async () => ({
              Component: (await import('../features/grading/GradingPage.tsx')).GradingPage,
            }),
          },
          {
            path: 'grading/:attemptId',
            lazy: async () => ({
              Component: (await import('../features/grading/AttemptReviewPage.tsx'))
                .AttemptReviewPage,
            }),
          },
          {
            path: 'users',
            lazy: async () => ({
              Component: (await import('../features/users/UsersPage.tsx')).UsersPage,
            }),
          },
          {
            path: 'users/:userId',
            lazy: async () => ({
              Component: (await import('../features/users/UserPage.tsx')).UserPage,
            }),
          },
          {
            path: 'enrolments',
            lazy: async () => ({
              Component: (await import('../features/enrolments/EnrolmentsPage.tsx')).EnrolmentsPage,
            }),
          },
          {
            path: 'batches',
            lazy: async () => ({
              Component: (await import('../features/enrolments/BatchesPage.tsx')).BatchesPage,
            }),
          },
          {
            path: 'system-status',
            lazy: async () => ({
              Component: (await import('../features/system-status/SystemStatusPage.tsx'))
                .SystemStatusPage,
            }),
          },
          {
            path: 'account',
            lazy: async () => ({
              Component: (await import('../features/account/AccountPage.tsx')).AccountPage,
            }),
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      {
        path: 'learner',
        lazy: async () => ({ Component: (await import('./LearnerShell.tsx')).LearnerShell }),
        children: [
          { index: true, element: <Navigate to="courses" replace /> },
          {
            path: 'courses',
            lazy: async () => ({
              Component: (await import('../features/learning/MyCoursesPage.tsx')).MyCoursesPage,
            }),
          },
          {
            path: 'catalogue',
            lazy: async () => ({
              Component: (await import('../features/learning/CataloguePage.tsx')).CataloguePage,
            }),
          },
          {
            path: 'notifications',
            lazy: async () => ({
              Component: (await import('../features/learning/NotificationsPage.tsx'))
                .NotificationsPage,
            }),
          },
          {
            path: 'courses/:courseId',
            lazy: async () => ({
              Component: (await import('../features/learning/LearnerCoursePage.tsx'))
                .LearnerCoursePage,
            }),
          },
          {
            path: 'courses/:courseId/assessments/:assessmentId',
            lazy: async () => ({
              Component: (await import('../features/learning/LearnerAssessmentPage.tsx'))
                .LearnerAssessmentPage,
            }),
          },
          {
            path: 'account',
            lazy: async () => ({
              Component: (await import('../features/account/AccountPage.tsx')).AccountPage,
            }),
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
