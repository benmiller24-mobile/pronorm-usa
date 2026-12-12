import React from 'react';
import { isPrivateFile, openPrivateFile } from '../../lib/private-files';

/**
 * A link to a library file. Public files are ordinary links; files in private storage are opened through a
 * link that works for one hour for the signed-in person.
 */
export default function FileLink({ url, children, style }: { url: string; children: React.ReactNode; style?: React.CSSProperties }) {
  if (isPrivateFile(url)) {
    return (
      <a href="#" role="link" style={style}
        onClick={(e) => { e.preventDefault(); void openPrivateFile(url); }}>
        {children}
      </a>
    );
  }
  return <a href={url} target="_blank" rel="noopener noreferrer" style={style}>{children}</a>;
}
