import React, { useState, useEffect } from 'react';
import { BookmarkManager, Bookmark } from './BookmarkManager';
import { useTranslation } from './i18n';

interface BookmarkBarProps {
  onNavigate?: (url: string) => void;
}

export const BookmarkBar: React.FC<BookmarkBarProps> = ({ onNavigate }) => {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [showAll, setShowAll] = useState(false);
  const { t } = useTranslation();

  useEffect(() => {
    const allBookmarks = BookmarkManager.getAll();
    console.log('[BookmarkBar] Loaded bookmarks:', allBookmarks.length);
    setBookmarks(allBookmarks);
  }, []);

  const loadBookmarks = () => {
    const allBookmarks = BookmarkManager.getAll();
    setBookmarks(allBookmarks);
  };

  const handleBookmarkClick = (url: string) => {
    if (onNavigate) {
      onNavigate(url);
    }
  };

  const handleRemoveBookmark = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (window.confirm(t('bookmarks.removeConfirm'))) {
      BookmarkManager.remove(id);
      loadBookmarks();
    }
  };

  const displayedBookmarks = showAll ? bookmarks : bookmarks.slice(0, 10);

  if (bookmarks.length === 0) {
    return null;
  }

  return (
    <div className="bookmark-bar">
      <div className="bookmark-bar__items">
        {displayedBookmarks.map((bookmark) => (
          <div
            key={bookmark.id}
            className="bookmark-bar__item"
            onClick={() => handleBookmarkClick(bookmark.url)}
            title={`${bookmark.title}\n${bookmark.url}`}
          >
            <span className="bookmark-bar__item-icon">🔖</span>
            <span className="bookmark-bar__item-title">{bookmark.title}</span>
            <button
              className="bookmark-bar__item-remove"
              onClick={(e) => handleRemoveBookmark(bookmark.id, e)}
              title={t('bookmarks.removeTitle')}
            >
              ✕
            </button>
          </div>
        ))}
        {bookmarks.length > 10 && (
          <button
            className="bookmark-bar__show-more"
            onClick={() => setShowAll(!showAll)}
          >
            {showAll
              ? t('bookmarks.less')
              : t('bookmarks.more', { count: bookmarks.length - 10 })}
          </button>
        )}
      </div>
    </div>
  );
};

export default BookmarkBar;
