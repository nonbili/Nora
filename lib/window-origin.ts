import { createContext } from 'react'

// Where the root that `measureInWindow` measures from sits in the window. Inside a native
// sheet that root is the sheet's content, not the window.
export const WindowOriginContext = createContext({ x: 0, y: 0 })
