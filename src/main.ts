import './ui/theme.css';
if (new URL(location.href).searchParams.get('studio') === 'legacy') {
  // The archive keeps its own gallery finish behind the boot backdrop.
  document.documentElement.classList.remove('nacre-boot');
  void import('./ui/app');
} else {
  void import('./ui/playground');
}
