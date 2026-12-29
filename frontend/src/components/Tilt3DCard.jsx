/**
 * Tilt3DCard props:
 * - children: React.ReactNode
 * - className?: string
 * - maxTilt?: number (degrees, default 5 — gently clamped for luxury feel)
 * - glare?: boolean (moving radial specular highlight on hover, default true)
 * - as?: React.ElementType (default 'div')
 * - ...rest: forwarded props (e.g. onClick, to, style)
 *
 * Automatically disables pointer tilt on touch devices and prefers-reduced-motion.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '../lib/format';

export default function Tilt3DCard({
  children,
  className,
  maxTilt = 5,
  glare = true,
  as: Component = 'div',
  style,
  ...rest
}) {
  const ref = useRef(null);
  const glareRef = useRef(null);
  const [interactive, setInteractive] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setInteractive(finePointer && !reduced);
  }, []);

  const handleMouseMove = useCallback(
    (e) => {
      if (!interactive || !ref.current) return;
      const rect = ref.current.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rotY = (px - 0.5) * 2 * maxTilt;
      const rotX = -(py - 0.5) * 2 * maxTilt;
      ref.current.style.transition = 'transform 90ms ease-out';
      ref.current.style.transform = `perspective(1100px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateY(-3px)`;
      if (glare && glareRef.current) {
        glareRef.current.style.opacity = '1';
        glareRef.current.style.background = `radial-gradient(circle at ${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.06) 35%, transparent 65%)`;
      }
    },
    [interactive, maxTilt, glare]
  );

  const handleMouseLeave = useCallback(() => {
    if (!ref.current) return;
    ref.current.style.transition = 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)';
    ref.current.style.transform = 'perspective(1100px) rotateX(0deg) rotateY(0deg) translateY(0px)';
    if (glareRef.current) {
      glareRef.current.style.opacity = '0';
    }
  }, []);

  return (
    <Component
      ref={ref}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{ transformStyle: 'preserve-3d', willChange: interactive ? 'transform' : 'auto', ...style }}
      className={cn('relative', className)}
      {...rest}
    >
      {children}
      {glare && <span ref={glareRef} className="tilt-glare" aria-hidden="true" />}
    </Component>
  );
}
