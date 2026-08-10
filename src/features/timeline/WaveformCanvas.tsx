import { useEffect, useRef } from 'react';

export function WaveformCanvas({ peaks }: { peaks: number[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks.length) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const scale = window.devicePixelRatio || 1;
    canvas.width = width * scale;
    canvas.height = height * scale;
    context.scale(scale, scale);
    context.clearRect(0, 0, width, height);
    context.strokeStyle = 'rgba(220, 214, 255, 0.72)';
    context.lineWidth = 1;
    context.beginPath();
    for (let x = 0; x < width; x += 1) {
      const peak = peaks[Math.floor((x / width) * peaks.length)] ?? 0;
      const amplitude = peak * height * 0.42;
      context.moveTo(x + 0.5, height / 2 - amplitude);
      context.lineTo(x + 0.5, height / 2 + amplitude);
    }
    context.stroke();
  }, [peaks]);
  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
