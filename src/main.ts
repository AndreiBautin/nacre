import './ui/theme.css';
if (new URL(location.href).searchParams.get('studio') === 'legacy') {
  void import('./ui/app');
} else {
  void import('./ui/playground');
}
