export default {
  videoContainer: function (content, desktopSrc, mobileSrc, props) {
    return `
    <figure class="video-wrapper">
      <video controls ${props ? props : ""}>
        <source src="/assets/videos/${mobileSrc || desktopSrc}" media="(max-width: 425px)" type="video/mp4">
        <source src="/assets/videos/${desktopSrc}" type="video/mp4">
      </video>
      <figcaption>${content}</figcaption>
    </figure>
  `;
  }
}
