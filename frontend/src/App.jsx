import { createBrowserRouter, RouterProvider } from "react-router" 
import Home from './components/Home.jsx'
import RootLayout from './components/RootLayout.jsx'
import Login from "./components/Login.jsx"
import Register from "./components/Register.jsx"
import Dashboard from "./components/Dashboard.jsx"
import DistributedDashboard from "./components/DistributedDashboard.jsx"
import SharedFileView from "./components/SharedFileView.jsx"
import Profile from './components/Profile.jsx'


function App() {
  const routerobj = createBrowserRouter([
    // Public routes (Marketing pages)
    {
      path: '/',
      element: <RootLayout />, 
      children: [
        { path: '', element: <Home /> },
        { path: 'login', element: <Login /> },
        { path: 'register', element: <Register /> }
      ]
    },
    { path: '/dashboard', element: <DistributedDashboard /> },
    { path: '/distributed', element: <DistributedDashboard /> },
    { path: '/classic', element: <Dashboard /> },
    { path: '/shared/:shareToken', element: <SharedFileView /> },
    { path: '/profile', element: <Profile /> },
  ])

  return <RouterProvider router={routerobj} />
}

export default App
