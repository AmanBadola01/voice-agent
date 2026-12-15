import { Canvas, useFrame } from '@react-three/fiber'
import { MeshDistortMaterial, Sphere } from '@react-three/drei'
import { useRef } from 'react'
import type { Mesh } from 'three'
import type { AgentStatus } from './AppContext'

function OrbMesh({
  color,
  status,
}: {
  color: string
  status: AgentStatus
}) {
  const ref = useRef<Mesh>(null)
  useFrame((state) => {
    if (!ref.current) return
    const t = state.clock.elapsedTime
    const pulse =
      status === 'speaking' ? 1 + Math.sin(t * 8) * 0.08 : status === 'listening' ? 1 + Math.sin(t * 3) * 0.04 : 1 + Math.sin(t * 0.8) * 0.02
    ref.current.scale.setScalar(pulse)
    ref.current.rotation.y = t * 0.15
  })
  const distort = status === 'speaking' ? 0.45 : status === 'listening' ? 0.32 : 0.22
  const speed = status === 'thinking' ? 3 : 1.5
  return (
    <Sphere ref={ref} args={[1, 64, 64]} scale={1.35}>
      <MeshDistortMaterial
        color={color}
        roughness={0.15}
        metalness={0.65}
        distort={distort}
        speed={speed}
        emissive={color}
        emissiveIntensity={status === 'idle' ? 0.15 : 0.35}
      />
    </Sphere>
  )
}

export function VoiceOrb({ color, status }: { color: string; status: AgentStatus }) {
  return (
    <div style={{ width: '100%', height: '100%', minHeight: 200 }}>
      <Canvas camera={{ position: [0, 0, 3.2], fov: 45 }} dpr={[1, 2]}>
        <ambientLight intensity={0.35} />
        <pointLight position={[4, 4, 4]} intensity={1.2} />
        <pointLight position={[-3, -2, 2]} intensity={0.5} color="#a78bfa" />
        <OrbMesh color={color} status={status} />
      </Canvas>
    </div>
  )
}