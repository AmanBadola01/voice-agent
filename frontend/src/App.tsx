import { Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './Layout'
import { Home } from './Home'
import { Personas } from './Personas'
import { Past } from './Past'
import { About } from './About'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="personas" element={<Personas />} />
        <Route path="past" element={<Past />} />
        <Route path="about" element={<About />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}