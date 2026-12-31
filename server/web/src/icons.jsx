const paths = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  back: <path d="M19 12H5.5M11 6l-6 6 6 6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  more: <><circle cx="5.5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="18.5" cy="12" r="1" /></>,
  settings: <path d="M4 7h16M4 12h16M4 17h16" />,
  edit: <path d="M4.5 19.5 5.5 15 16 4.5a2 2 0 0 1 3 3L8.5 18z" />,
  check: <path d="m5.5 12.5 4.3 4.3L18.5 8" />,
  pin: <path d="M9 4h6l-.8 6 3.3 3.5h-11L9.800 10zM12 13.500V20" />,
  heart: <path d="M12 19.500 5.300 13a4.300 4.300 0 0 1 6.100-6l.6.6.6-.6a4.300 4.300 0 0 1 6.100 6z" />,
  copy: <><rect x="8.500" y="8.500" width="11" height="11" rx="2.500" /><path d="M15.500 8.500V7A2.500 2.500 0 0 0 13 4.500H7A2.500 2.500 0 0 0 4.500 7v6A2.500 2.500 0 0 0 7 15.500h1.500" /></>,
  trash: <path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l.8 12.500h9.400L17.500 7M10.200 11v5M13.800 11v5" />,
  lock: <><rect x="5" y="10.500" width="14" height="9.500" rx="2.500" /><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500" /></>,
  repeat: <path d="M5 11V9.500A2.500 2.500 0 0 1 7.500 7H19M16 4l3 3-3 3M19 13v1.500a2.500 2.500 0 0 1-2.500 2.500H5M8 20l-3-3 3-3" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  heading: <path d="M6 5v14M18 5v14M6 12h12" />,
  bold: <path d="M7.500 5h5.300a3.400 3.400 0 0 1 0 6.900H7.500zM7.500 11.900h6.200a3.550 3.550 0 0 1 0 7.100H7.500z" />,
  list: <><path d="M9.500 7H20M9.500 12H20M9.500 17H20" /><circle cx="5" cy="7" r=".8" /><circle cx="5" cy="12" r=".8" /><circle cx="5" cy="17" r=".8" /></>,
  task: <><rect x="4.500" y="4.500" width="15" height="15" rx="4" /><path d="m8.500 12.300 2.500 2.500 4.700-5" /></>,
  quote: <path d="M5 5v14M10 8h9M10 12h9M10 16h6" />,
  image: <><rect x="4" y="5" width="16" height="14" rx="3" /><circle cx="9" cy="10" r="1.400" /><path d="m5 17 4.500-4 3 2.500L16 12l4 4" /></>,
}
export const Icon = ({ name, size = 22, fill }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
)
