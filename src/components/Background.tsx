export default function Background() {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 pointer-events-none z-0 opacity-60"
      style={{
        backgroundImage:
          'radial-gradient(circle at 20% 20%, rgb(91 76 230 / 0.08), transparent 45%), radial-gradient(circle at 80% 80%, rgb(16 185 129 / 0.06), transparent 45%)',
      }}
    />
  );
}
