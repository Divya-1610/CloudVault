import { useCallback, useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import useAuthStore from '../store/useAuthStore'
import logo from '../assets/logo.png'
import { useNavigate } from 'react-router'
import { API_URLS } from '../config/api.js'
import ShareAccessModal from './distributed/ShareAccessModal.jsx'

const IMAGE_TYPES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'avif']
const DOCUMENT_TYPES = ['pdf', 'docx', 'txt', 'pages', 'md', 'csv', 'json', 'xlsx']
const PREVIEW_TEXT_TYPES = ['txt', 'md', 'json', 'csv', 'log']
const KNOWN_TYPES = [...IMAGE_TYPES, ...DOCUMENT_TYPES]

export function Dashboard() {
  const navigate = useNavigate()
  const { user, logoutUser } = useAuthStore()
  const userId = user?._id

  const firstName = user?.firstName || 'User'
  const lastName = user?.lastName || ''
  const email = user?.email || ''
  const initial = firstName.charAt(0).toUpperCase()

  const [allFiles, setAllFiles] = useState([])
  const [currentFolder, setCurrentFolder] = useState('all')
  const [isUploading, setIsUploading] = useState(false)
  const [msg, setMsg] = useState('')
  const [errmsg, setErrmsg] = useState('')
  const [brokenImages, setBrokenImages] = useState({})
  const [previewFile, setPreviewFile] = useState(null)
  const [previewTextContent, setPreviewTextContent] = useState('')
  const [shareModalFile, setShareModalFile] = useState(null)

  const handleLogout = async () => {
    try {
      await axios.post(API_URLS.LOGOUT, {}, { withCredentials: true })
    } catch {
      // Finish local logout even if the server can't be reached.
    }
    logoutUser()
    navigate('/login')
  }

  const resolvePreviewUrl = (file) => API_URLS.STORAGE_PREVIEW(file._id)

  const resolveDownloadUrl = (file) => API_URLS.STORAGE_DOWNLOAD(file._id)

  const fetchFiles = useCallback(async ({ quiet = false } = {}) => {
    if (!userId) return

    try {
      const resobj = await axios.get(API_URLS.FILE_LIST(userId), {
        withCredentials: true,
      })

      if (resobj.status === 200) {
        setAllFiles(resobj.data.payload || [])
        setBrokenImages({})
      }
    } catch (err) {
      console.error(err)
      if (!quiet) setErrmsg('Could not sync your cloud storage directory.')
    }
  }, [userId])

  useEffect(() => {
    if (!userId) return
    fetchFiles()
  }, [fetchFiles, userId])

  useEffect(() => {
    if (!userId) return undefined
    const intervalId = window.setInterval(() => fetchFiles({ quiet: true }), 15000)
    return () => window.clearInterval(intervalId)
  }, [fetchFiles, userId])

  const folderCounts = useMemo(() => {
    let images = 0
    let docs = 0
    let others = 0

    allFiles.forEach((file) => {
      const type = file.filetype?.toLowerCase()

      if (IMAGE_TYPES.includes(type)) images++
      else if (DOCUMENT_TYPES.includes(type)) docs++
      else others++
    })

    return {
      all: allFiles.length,
      images,
      docs,
      others,
      shared: allFiles.filter((file) => file.isSharedWithMe).length,
    }
  }, [allFiles])

  const filteredFiles = useMemo(() => {
    if (currentFolder === 'shared') {
      return allFiles.filter((file) => file.isSharedWithMe)
    }

    if (currentFolder === 'images') {
      return allFiles.filter((file) =>
        IMAGE_TYPES.includes(file.filetype?.toLowerCase())
      )
    }

    if (currentFolder === 'documents') {
      return allFiles.filter((file) =>
        DOCUMENT_TYPES.includes(file.filetype?.toLowerCase())
      )
    }

    if (currentFolder === 'others') {
      return allFiles.filter(
        (file) => !KNOWN_TYPES.includes(file.filetype?.toLowerCase())
      )
    }

    return allFiles
  }, [allFiles, currentFolder])

  const handleFileUpload = async (e) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    const targetFile = files[0]

    if (!userId) {
      setErrmsg('User session missing. Please log in again.')
      return
    }

    e.target.value = null

    const formData = new FormData()
    formData.append('file', targetFile)
    formData.append('userId', userId)

    try {
      setIsUploading(true)
      setMsg('')
      setErrmsg('')

      const resobj = await axios.post(API_URLS.STORAGE_UPLOAD, formData, {
        withCredentials: true,
        headers: { 'Content-Type': 'multipart/form-data' },
      })

      if (resobj.status === 201 || resobj.status === 200) {
        setMsg('File encrypted and distributed across storage nodes!')
        fetchFiles()
      }
    } catch (err) {
      console.log('Upload Error payload:', err.response?.data)

      const serverErr = err.response?.data?.message
      setErrmsg(
        serverErr
          ? Array.isArray(serverErr)
            ? serverErr.join(', ')
            : serverErr
          : 'Upload failed. Extension might not be supported.'
      )
    } finally {
      setIsUploading(false)
    }
  }

  const handleDeleteFile = async (id, cloudinaryPublicId) => {
    if (
      !window.confirm(
        'Move this file to Trash? (Retained for 30 days in Distributed Vault before permanent purge.)'
      )
    )
      return

    try {
      setMsg('')
      setErrmsg('')

      const resobj = await axios.delete(API_URLS.FILE_DELETE(id), {
        data: { publicId: cloudinaryPublicId },
        withCredentials: true,
      })

      if (resobj.status === 200) {
        setMsg(resobj.data.message || 'File moved to Trash!')
        fetchFiles()
      }
    } catch (err) {
      console.error(err)
      setErrmsg(err.response?.data?.message || 'Could not complete delete command.')
    }
  }

  const handleOpenPreview = async (file) => {
    setPreviewFile(file)
    setPreviewTextContent('')
    const ext = file.filetype?.toLowerCase()
    if (PREVIEW_TEXT_TYPES.includes(ext)) {
      try {
        const res = await fetch(resolvePreviewUrl(file), {
          credentials: 'include',
        })
        if (res.ok) {
          const text = await res.text()
          setPreviewTextContent(text.slice(0, 20000))
        }
      } catch {
        setPreviewTextContent('Unable to load text preview.')
      }
    }
  }

  const handleDownloadFile = async (file) => {
    try {
      setMsg('Preparing download stream...')
      setErrmsg('')

      const downloadUrl = resolveDownloadUrl(file)
      const response = await fetch(downloadUrl, {
        credentials: 'include',
      })
      if (!response.ok) {
        throw new Error('Download stream returned an error.')
      }
      const blob = await response.blob()
      const localUrl = window.URL.createObjectURL(blob)

      const virtualLink = document.createElement('a')
      virtualLink.href = localUrl
      virtualLink.setAttribute('download', file.filename)
      document.body.appendChild(virtualLink)
      virtualLink.click()
      virtualLink.remove()

      window.URL.revokeObjectURL(localUrl)
      setMsg('')
    } catch (err) {
      console.error('Download failed:', err)
      setMsg('')
      setErrmsg('Download failed. Link might be restricted or storage node offline.')
    }
  }

  const handleSaveShare = async (fileId, sharePayload) => {
    try {
      const response = await axios.patch(API_URLS.STORAGE_SHARE(fileId), sharePayload, {
        withCredentials: true,
      })
      setShareModalFile(null)
      setMsg(response.data.message || 'Sharing settings saved.')
      fetchFiles()
    } catch (error) {
      throw error
    }
  }

  const handleValidateShareUser = useCallback(async (fileId, emailAddress) => {
    const response = await axios.post(
      API_URLS.STORAGE_SHARE_VALIDATE_USER(fileId),
      { email: emailAddress },
      { withCredentials: true }
    )
    return response.data.payload
  }, [])

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="w-full bg-white border-b border-gray-100 shadow-sm sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="h-16 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 flex items-center justify-center shadow-sm">
                <img src={logo} alt="logo" className="w-full h-full rounded-xl" />
              </div>

              <div className="leading-tight">
                <h1 className="font-black text-xl tracking-tight text-gray-900 uppercase">
                  Cloud<span className="text-blue-600">Vault</span>
                </h1>
                <p className="hidden sm:block text-xs font-semibold text-gray-400 uppercase tracking-wider">
                  Secure File Storage
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="hidden sm:inline-flex px-3 py-1.5 rounded-xl text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-100 cursor-pointer transition-colors"
              >
                Distributed Vault →
              </button>
              {user ? (
                <>
                  <div className="flex flex-col text-right">
                    <span className="text-sm font-bold text-gray-800 capitalize">
                      {firstName} {lastName}
                    </span>

                    {email && (
                      <span className="hidden sm:block text-xs text-gray-400 font-medium truncate max-w-[180px]">
                        {email}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate('/profile')}
                    className="w-9 h-9 rounded-xl bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white font-black text-sm flex items-center justify-center border border-blue-100 hover:border-blue-600 cursor-pointer transition-all duration-200 uppercase select-none active:scale-95"
                    title="Go to profile"
                  >
                    {initial}
                  </button>

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="bg-gray-50 hover:bg-red-50 text-gray-600 hover:text-red-600 font-bold text-xs py-2 px-3.5 rounded-xl border border-gray-200 hover:border-red-100 transition-all cursor-pointer"
                  >
                    Logout
                  </button>
                </>
              ) : (
                <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                  Session Disconnected
                </span>
              )}
            </div>
          </div>
        </div>
      </nav>

      <div className="max-w-7xl mx-auto p-4 flex flex-col md:flex-row gap-6 mt-2">
        <div className="w-full md:w-64 bg-white shadow-xl rounded-2xl p-4 h-fit flex flex-col gap-4">
          <label
            className={`w-full flex items-center justify-center gap-2 font-bold py-3 px-4 rounded-xl transition-all cursor-pointer shadow-md text-sm ${
              isUploading
                ? 'bg-gray-400 text-gray-200 cursor-not-allowed'
                : 'bg-blue-600 text-white hover:bg-blue-700'
            }`}
          >
            {isUploading ? 'Uploading...' : '➕ Upload File'}
            <input
              type="file"
              className="hidden"
              onChange={handleFileUpload}
              disabled={isUploading}
            />
          </label>

          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-400 px-3 mb-2">
              Folders
            </p>

            <FolderButton active={currentFolder === 'all'} onClick={() => setCurrentFolder('all')} label="All Files" count={folderCounts.all} />
            <FolderButton active={currentFolder === 'images'} onClick={() => setCurrentFolder('images')} label="Images" count={folderCounts.images} />
            <FolderButton active={currentFolder === 'documents'} onClick={() => setCurrentFolder('documents')} label="Documents" count={folderCounts.docs} />
            <FolderButton active={currentFolder === 'others'} onClick={() => setCurrentFolder('others')} label="Others" count={folderCounts.others} />
            <FolderButton active={currentFolder === 'shared'} onClick={() => setCurrentFolder('shared')} label="Shared with me" count={folderCounts.shared} />
          </div>
        </div>

        <div className="flex-1 bg-gray-50 p-6 rounded-2xl shadow-inner min-h-[calc(100vh-6rem)]">
          <div className="mb-6 bg-white border border-gray-100 rounded-2xl p-5 shadow-sm">
            <p className="text-sm font-semibold text-gray-400 uppercase tracking-wider">
              Welcome back
            </p>
            <h2 className="text-2xl font-black text-gray-900 capitalize mt-1">
              {firstName}'s Drive
            </h2>
            <p className="text-sm text-gray-500 mt-1">
              Manage your uploaded files here.
            </p>
          </div>

          <div className="border-b pb-4 mb-6">
            <h1 className="text-3xl font-black text-gray-900 capitalize tracking-tight">
              {currentFolder === 'all' && 'Files'}
              {currentFolder === 'images' && 'Images'}
              {currentFolder === 'documents' && 'Documents'}
              {currentFolder === 'others' && 'Other files'}
              {currentFolder === 'shared' && 'Shared with me'}
            </h1>
          </div>

          {msg && (
            <div className="mb-6 text-green-700 bg-green-50 p-3 rounded-xl border border-green-200 font-semibold">
              {msg}
            </div>
          )}

          {errmsg && (
            <div className="mb-6 text-red-600 bg-red-50 p-3 rounded-xl border border-red-200 font-semibold">
              {errmsg}
            </div>
          )}

          {filteredFiles.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 border-2 border-dashed rounded-2xl bg-white">
              <span className="text-5xl mb-4">📂</span>
              <h3 className="text-xl font-bold text-gray-700">This folder is empty</h3>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
              {filteredFiles.map((file) => {
                const ext = file.filetype?.toLowerCase()
                const isImage = IMAGE_TYPES.includes(ext)
                const isPdf = ext === 'pdf'
                const isText = PREVIEW_TEXT_TYPES.includes(ext)
                const previewUrl = resolvePreviewUrl(file)
                const isImageBroken = brokenImages[file._id]
                const isSharedWithMe = Boolean(file.isSharedWithMe)
                const canDownload = !isSharedWithMe || file.sharePermission === 'download'

                return (
                  <div
                    key={file._id}
                    className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col"
                  >
                    <div className="p-4 min-h-[96px]">
                      <div className="min-w-0">
                        <h3 className="font-black text-gray-800 truncate" title={file.filename}>
                          {file.filename}
                        </h3>
                        <p className="text-xs font-semibold text-gray-400 uppercase truncate">
                          {file.filetype || 'Unknown'} •{' '}
                          {file.storageMode === 'cloudinary' ? 'Cloudinary' : 'Distributed'}
                        </p>
                        {isSharedWithMe && (
                          <p className="mt-1 text-[11px] font-semibold text-blue-700 truncate" title={`Shared by ${file.sharedBy || 'a registered user'} · ${canDownload ? 'Download allowed' : 'Preview only'}`}>
                            Shared by {file.sharedBy || 'a registered user'} · {canDownload ? 'Download allowed' : 'Preview only'}
                          </p>
                        )}
                      </div>
                    </div>

                    <div
                      onClick={() => handleOpenPreview(file)}
                      className="h-40 bg-gray-100 flex items-center justify-center overflow-hidden cursor-pointer relative group"
                      title="Click to preview"
                    >
                      {isImage && !isImageBroken ? (
                        <img
                          src={previewUrl}
                          alt={file.filename}
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, [file._id]: true }))
                          }
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : isPdf ? (
                        <div className="text-center px-3">
                          <span className="text-3xl block mb-1">📄</span>
                          <span className="text-xs font-bold text-blue-600">
                            Click to Preview PDF
                          </span>
                        </div>
                      ) : isText ? (
                        <div className="text-center px-3">
                          <span className="text-3xl block mb-1">📝</span>
                          <span className="text-xs font-bold text-blue-600">
                            Click to Preview Text
                          </span>
                        </div>
                      ) : (
                        <span className="text-sm font-semibold text-gray-400">
                          {isImageBroken ? 'Preview Unavailable' : 'Click for File Details'}
                        </span>
                      )}
                    </div>

                    <div className="mt-auto p-4 pt-3 border-t border-gray-100">
                      <span className="block text-xs font-bold text-gray-400 mb-3">
                        {((file.size || 0) / 1024).toFixed(1)} KB
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenPreview(file)}
                          className={`inline-flex min-w-0 min-h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-gray-100 px-2 py-2 text-xs font-bold text-gray-700 transition-colors hover:bg-gray-200 cursor-pointer ${isSharedWithMe && !canDownload ? 'col-span-2' : ''}`}
                          title="Preview file"
                          aria-label={`Preview ${file.filename}`}
                        >
                          <span aria-hidden="true">👁️</span><span>Preview</span>
                        </button>
                        {!isSharedWithMe && (
                          <button
                            type="button"
                            onClick={() => setShareModalFile(file)}
                            className="inline-flex min-w-0 min-h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-indigo-50 px-2 py-2 text-xs font-bold text-indigo-700 transition-colors hover:bg-indigo-100 cursor-pointer"
                            title="Share with registered users"
                            aria-label={`Share ${file.filename}`}
                          >
                            <span aria-hidden="true">↗</span><span>Share</span>
                          </button>
                        )}
                        {!isSharedWithMe && (
                          <button
                            type="button"
                            onClick={() => handleDeleteFile(file._id, file.cloudinaryId)}
                            className="inline-flex min-w-0 min-h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-red-100 bg-red-50 px-2 py-2 text-xs font-bold text-red-600 transition-colors hover:bg-red-100 cursor-pointer"
                            title="Move to Trash (30-day retention)"
                            aria-label={`Move ${file.filename} to Trash`}
                          >
                            <span aria-hidden="true">🗑️</span><span>Trash</span>
                          </button>
                        )}
                        {canDownload && (
                          <button
                            type="button"
                            onClick={() => handleDownloadFile(file)}
                            className="inline-flex min-w-0 min-h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-blue-600 px-2 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-blue-700 cursor-pointer"
                            aria-label={`Download ${file.filename}`}
                          >
                            <span aria-hidden="true">⬇️</span><span>Download</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {previewFile && (
        <div
          onClick={() => setPreviewFile(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden"
          >
            <div className="p-4 border-b border-gray-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-black text-gray-900 truncate">{previewFile.filename}</h3>
                <p className="text-xs text-gray-400 font-semibold uppercase">
                  {previewFile.filetype} • {((previewFile.size || 0) / 1024).toFixed(1)} KB
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {(!previewFile.isSharedWithMe || previewFile.sharePermission === 'download') && (
                  <button
                    type="button"
                    onClick={() => handleDownloadFile(previewFile)}
                    className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer"
                  >
                    ⬇️ Download
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewFile(null)}
                  className="bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer"
                >
                  ✕ Close
                </button>
              </div>
            </div>

            <div className="flex-1 bg-gray-50 overflow-auto flex items-center justify-center p-4 min-h-[300px]">
              {IMAGE_TYPES.includes(previewFile.filetype?.toLowerCase()) ? (
                <img
                  src={`${resolvePreviewUrl(previewFile)}${previewFile.isSharedWithMe && previewFile.sharePermission !== 'download' ? '#toolbar=0&navpanes=0' : ''}`}
                  alt={previewFile.filename}
                  className="max-h-[70vh] max-w-full object-contain rounded-xl shadow-sm"
                />
              ) : previewFile.filetype?.toLowerCase() === 'pdf' ? (
                <iframe
                  src={resolvePreviewUrl(previewFile)}
                  title={previewFile.filename}
                  className="w-full h-[70vh] rounded-xl border border-gray-200 bg-white"
                />
              ) : PREVIEW_TEXT_TYPES.includes(previewFile.filetype?.toLowerCase()) ? (
                <pre className="w-full max-h-[70vh] overflow-auto bg-white border border-gray-200 rounded-xl p-4 text-xs font-mono text-gray-800 whitespace-pre-wrap">
                  {previewTextContent || 'Loading preview...'}
                </pre>
              ) : (
                <div className="text-center py-10">
                  <p className="text-4xl mb-3">📁</p>
                  <p className="text-sm font-bold text-gray-700">
                    Inline preview is not supported for .{previewFile.filetype} files.
                  </p>
                  <p className="text-xs text-gray-400 mt-1">
                    Click Download above to save and open this file locally.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {shareModalFile && (
        <ShareAccessModal
          file={shareModalFile}
          onClose={() => setShareModalFile(null)}
          onSaveShare={handleSaveShare}
          onValidateUser={handleValidateShareUser}
        />
      )}
    </div>
  )
}

function FolderButton({ active, onClick, label, count }) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex justify-between items-center px-4 py-2.5 rounded-xl font-bold text-sm transition-colors ${
        active ? 'bg-blue-50 text-blue-600' : 'text-gray-600 hover:bg-gray-100'
      }`}
    >
      <span>{label}</span>
      <span className="text-xs bg-gray-200 text-gray-700 px-2 py-0.5 rounded-full">
        {count}
      </span>
    </button>
  )
}

export default Dashboard
